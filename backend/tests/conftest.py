"""Pytest fixtures and configuration."""

import contextlib
import copy
import importlib
import os
from collections.abc import AsyncGenerator
from typing import Any
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

import app.database as app_db
from app.config import settings
from app.database import get_db_session
from app.main import app
from app.models.candidate import CandidateProfile
from app.models.cv import CVVersion
from app.models.job import JobOffer
from app.services.candidate_parser import candidate_parser

test_engine = create_async_engine(
    settings.DATABASE_URL,
    poolclass=NullPool,
    future=True,
)

test_session_factory = async_sessionmaker(
    bind=test_engine,
    autoflush=False,
    expire_on_commit=False,
    class_=AsyncSession,
)


async def override_get_db_session() -> AsyncGenerator[AsyncSession, None]:
    """Dependency override providing isolated sessions without cross-loop pooling."""
    async with test_session_factory() as session:
        try:
            yield session
        finally:
            await session.close()


app.dependency_overrides[get_db_session] = override_get_db_session
app_db.async_session_factory = test_session_factory


def get_ai_test_provider() -> str:
    """Return effective test AI provider ('local', 'cloud', or 'mock').

    Precedence:
    1. TEST_AI_PROVIDER or AI_TEST_PROVIDER in environment variables
    2. settings.TEST_AI_PROVIDER from application settings / .env
    3. Default to 'local'
    """
    env_val = os.getenv("TEST_AI_PROVIDER") or os.getenv("AI_TEST_PROVIDER")
    if env_val:
        return env_val.lower().strip()
    return getattr(settings, "TEST_AI_PROVIDER", "local").lower().strip()


@pytest.fixture
def ai_test_provider() -> str:
    """Fixture providing the active test AI execution provider ('local', 'cloud', or 'mock')."""
    return get_ai_test_provider()


def _resolve_callable(target: str) -> Any:
    """Dynamically resolve dotted target path to object."""
    parts = target.split(".")
    for i in range(len(parts), 0, -1):
        try:
            mod = importlib.import_module(".".join(parts[:i]))
            obj = mod
            for r in parts[i:]:
                obj = getattr(obj, r)
            return obj
        except (ImportError, AttributeError):
            continue
    raise ValueError(f"Cannot resolve target {target}")


@contextlib.contextmanager
def controlled_ai_mock(
    target: str,
    mock_return: Any = None,
    mock_side_effect: Any = None,
    force_mock: bool = False,
):
    """Context manager controlling whether AI test invocations execute real models or mocks.

    - When get_ai_test_provider() == 'mock' or force_mock=True:
        Applies standard unittest.mock.patch returning mock_return / mock_side_effect.
    - When get_ai_test_provider() == 'local':
        Routes execution to local Ollama (wrapping call with AsyncMock).
    - When get_ai_test_provider() == 'cloud':
        Routes execution to Cloud API (Gemini/OpenAI) using configured API keys.
    """
    mode = get_ai_test_provider()
    is_exception_test = False
    if mock_side_effect is not None:
        if isinstance(mock_side_effect, BaseException) or (
            isinstance(mock_side_effect, type) and issubclass(mock_side_effect, BaseException)
        ):
            is_exception_test = True

    if force_mock or is_exception_test or mode == "mock":
        with patch(target, new_callable=AsyncMock) as mocked:
            if mock_side_effect is not None:
                mocked.side_effect = mock_side_effect
            else:
                mocked.return_value = mock_return
            yield mocked
    else:
        original_func = _resolve_callable(target)

        async def real_executor(*args: Any, **kwargs: Any) -> Any:
            if mode == "local":
                kwargs["provider"] = "local"
                if not kwargs.get("model"):
                    kwargs["model"] = settings.INITIAL_OLLAMA_MODEL
            elif mode == "cloud":
                kwargs["provider"] = settings.INITIAL_API_PROVIDER or "gemini"
                curr_model = kwargs.get("model")
                if not curr_model or "gemini-2.5-flash" in str(curr_model):
                    kwargs["model"] = settings.INITIAL_API_MODEL or "gemini-3.8-flash"
                if kwargs["provider"] == "gemini" and not kwargs.get("api_key"):
                    kwargs["api_key"] = settings.GEMINI_API_KEY
                elif kwargs["provider"] == "openai" and not kwargs.get("api_key"):
                    kwargs["api_key"] = settings.OPENAI_API_KEY
            return await original_func(*args, **kwargs)

        with patch(target, new_callable=AsyncMock) as mocked:
            mocked.side_effect = real_executor
            yield mocked


async def snapshot_candidate_profiles(session: AsyncSession) -> list[dict[str, Any]]:
    """Capture an exact deep-copied snapshot of all rows in candidate_profile."""
    result = await session.execute(select(CandidateProfile).order_by(CandidateProfile.id))
    rows = result.scalars().all()
    return [
        {
            "id": row.id,
            "full_name": row.full_name,
            "contact_info": copy.deepcopy(row.contact_info),
            "sections": copy.deepcopy(row.sections),
            "default_sections": copy.deepcopy(row.default_sections),
            "updated_at": row.updated_at,
        }
        for row in rows
    ]


async def restore_candidate_profiles(
    session: AsyncSession,
    snapshot: list[dict[str, Any]],
) -> None:
    """Restore candidate_profile table atomically to the exact state captured in snapshot."""
    await session.execute(delete(CandidateProfile))
    for row in snapshot:
        session.add(
            CandidateProfile(
                id=row["id"],
                full_name=row["full_name"],
                contact_info=copy.deepcopy(row["contact_info"]),
                sections=copy.deepcopy(row["sections"]),
                default_sections=copy.deepcopy(row["default_sections"]),
                updated_at=row["updated_at"],
            )
        )
    await session.commit()


@pytest.fixture(scope="session", autouse=True)
async def preserve_candidate_profile_session() -> AsyncGenerator[None, None]:
    """Snapshot real knowledge base before tests, seed Jan Kowalski mock data, and restore after."""
    async with test_session_factory() as session:
        original_snapshot = await snapshot_candidate_profiles(session)
        await candidate_parser.reset_to_default(session)

    try:
        yield
    finally:
        async with test_session_factory() as session:
            await restore_candidate_profiles(session, original_snapshot)


@pytest.fixture(scope="session", autouse=True)
async def session_cleanup_lingering_test_jobs() -> AsyncGenerator[None, None]:
    """Purge lingering test job offers and linked CV versions before and after the session."""

    async def _purge() -> None:
        async with test_session_factory() as session:
            test_job_ids_subquery = select(JobOffer.id).where(
                or_(
                    JobOffer.source_url.ilike("%pytest%"),
                    JobOffer.source_url.ilike("%realtime%"),
                    JobOffer.source_url.ilike("%batch%"),
                    JobOffer.source_url.ilike("%example.com%"),
                )
            )
            await session.execute(
                delete(CVVersion).where(CVVersion.job_offer_id.in_(test_job_ids_subquery))
            )
            await session.execute(
                delete(JobOffer).where(
                    or_(
                        JobOffer.source_url.ilike("%pytest%"),
                        JobOffer.source_url.ilike("%realtime%"),
                        JobOffer.source_url.ilike("%batch%"),
                        JobOffer.source_url.ilike("%example.com%"),
                    )
                )
            )
            await session.commit()

    await _purge()
    try:
        yield
    finally:
        await _purge()


@pytest.fixture(autouse=True)
async def cleanup_database_records() -> AsyncGenerator[None, None]:
    """Track and purge test JobOffer/CVVersion records and restore per-test candidate baseline."""
    async with test_session_factory() as session:
        pre_test_cv_ids = set((await session.execute(select(CVVersion.id))).scalars().all())
        pre_test_job_ids = set((await session.execute(select(JobOffer.id))).scalars().all())
        pre_test_candidate_snapshot = await snapshot_candidate_profiles(session)

    try:
        yield
    finally:
        async with test_session_factory() as session:
            # 1. Delete CV versions first to preserve FK constraints
            post_test_cv_ids = set((await session.execute(select(CVVersion.id))).scalars().all())
            new_cv_ids = post_test_cv_ids - pre_test_cv_ids
            if new_cv_ids:
                await session.execute(delete(CVVersion).where(CVVersion.id.in_(new_cv_ids)))

            # 2. Delete Job offers
            post_test_job_ids = set((await session.execute(select(JobOffer.id))).scalars().all())
            new_job_ids = post_test_job_ids - pre_test_job_ids
            if new_job_ids:
                await session.execute(delete(JobOffer).where(JobOffer.id.in_(new_job_ids)))

            await session.commit()

            # 3. Restore candidate_profile baseline if modified during the test
            post_test_candidate_snapshot = await snapshot_candidate_profiles(session)
            if post_test_candidate_snapshot != pre_test_candidate_snapshot:
                await restore_candidate_profiles(session, pre_test_candidate_snapshot)


@pytest.fixture
async def sample_job_offer() -> AsyncGenerator[JobOffer, None]:
    """Provide an isolated JobOffer instance for CV generation and tailoring tests."""
    import uuid

    url = f"https://pracuj.pl/praca/pytest-cv-job-{uuid.uuid4()}"
    portal = "pracuj"
    job = JobOffer(
        source_url=url,
        source_portal=portal,
        company_name="Pytest Corp",
        role_title="Senior Python Engineer",
        status="ready",
        work_model="hybrid",
        work_model_details="2 dni w biurze",
        raw_payload={
            "source_url": url,
            "source_portal": portal,
            "title": "Senior Python Engineer",
            "company": "Pytest Corp",
            "description_text": (
                "Poszukujemy Senior Python Engineera z dobrą znajomością "
                "FastAPI, PostgreSQL i Docker."
            ),
            "requirements_raw": ["Python", "FastAPI", "PostgreSQL", "Docker"],
        },
        structured_data={
            "role_summary": (
                "Senior Python Engineer role focusing on FastAPI and cloud architecture."
            ),
            "must_have": ["Python", "FastAPI", "PostgreSQL"],
            "nice_to_have": ["Docker", "Kubernetes"],
            "tech_stack": ["Python", "FastAPI", "PostgreSQL", "Docker"],
            "benefits": ["B2B", "Remote"],
            "experience_level": "Senior",
        },
    )
    async with test_session_factory() as session:
        session.add(job)
        await session.commit()
        await session.refresh(job)

    yield job


@pytest.fixture
async def async_client() -> AsyncGenerator[httpx.AsyncClient, None]:
    """Async HTTP client bound to FastAPI application."""
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
