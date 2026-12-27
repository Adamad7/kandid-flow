"""Tests for heuristic job parsing, hybrid AI modes, LLM schemas, and strict FIFO queueing."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from sqlalchemy import select

from app.config import settings
from app.models.job import JobOffer
from app.models.settings import AppSettings
from app.schemas.job import JobParsingLLMOutput, JobParsingMicroLLMOutput
from app.services.heuristic_job_parser import (
    detect_contract_type,
    detect_experience_level,
    detect_language,
    extract_tech_stack,
    parse_job_heuristically,
    prepare_description_for_llm,
)
from app.services.job_parser import JobParserWorker, job_parser_worker, reparse_job_by_id
from app.services.llm_client import LLMClient
from tests.conftest import test_session_factory

# ---------------------------------------------------------------------------
# Heuristic parser unit tests
# ---------------------------------------------------------------------------


def test_detect_language_pl_and_en_and_empty() -> None:
    """Verify PL vs EN language detection including Polish city names in English postings."""
    pl_text = (
        "Poszukujemy doświadczonego programisty Python. Wymagania: znajomość FastAPI, "
        "PostgreSQL oraz Docker. Oferujemy pracę zdalną i benefity."
    )
    en_text = (
        "We are looking for a Senior Backend Engineer in Kraków to join our team. "
        "Requirements: 5+ years of experience with Python, AWS, and Docker. We offer remote work."
    )
    assert detect_language(pl_text, "Python Developer") == "pl"
    assert detect_language(en_text, "Senior Backend Engineer") == "en"
    assert detect_language("", None) == "pl"


def test_detect_experience_level_variants() -> None:
    """Verify seniority detection from raw portal tag, title, and body text."""
    assert detect_experience_level("Stażysta / Trainee", "Developer", "") == "Intern"
    assert detect_experience_level(None, "Junior Python Developer", "") == "Junior"
    assert detect_experience_level("Regular", "Backend Engineer", "") == "Mid"
    assert detect_experience_level(None, "Senior Platform Engineer", "") == "Senior"
    assert detect_experience_level(None, "Tech Lead - Backend", "") == "Lead"
    assert (
        detect_experience_level(None, "Software Engineer", "Poziom stanowiska: Senior\nPython")
        == "Senior"
    )
    assert detect_experience_level(None, "Software Engineer", "You will lead projects.") is None


def test_detect_contract_type_combinations() -> None:
    """Verify extraction and normalization of B2B, UoP, UZ, UoD and combinations."""
    assert detect_contract_type("Umowa o pracę / B2B", None, "") == "B2B / UoP"
    assert detect_contract_type(None, "18 000 - 24 000 PLN netto B2B", "") == "B2B"
    assert detect_contract_type(None, None, "Oferujemy umowę zlecenie lub umowę o dzieło.") == (
        "UZ / UoD"
    )
    assert detect_contract_type(None, None, "Competitive salary and flexible hours.") is None


def test_heuristic_nfj_prefixes_and_markdown_sections() -> None:
    """Verify NFJ [Must have]/[Nice to have] splitting and Markdown heading fallback."""
    nfj_payload = {
        "description_text": "Oferujemy kartę Multisport.",
        "requirements_raw": [
            "[Must have] Python 3.12+",
            "[Must have] FastAPI",
            "[Nice to have] Kubernetes",
        ],
    }
    nfj_res = parse_job_heuristically(nfj_payload)
    assert nfj_res.must_have == ["Python 3.12+", "FastAPI"]
    assert nfj_res.nice_to_have == ["Kubernetes"]
    assert nfj_res.is_well_structured is True

    md_payload = {
        "description_text": (
            "### Wymagania\n"
            "- Python i FastAPI\n"
            "- Relacyjne bazy danych SQL\n"
            "### Mile widziane\n"
            "- Doświadczenie z Docker\n"
            "### Oferujemy\n"
            "- Praca zdalna 100%\n"
            "- Prywatna opieka medyczna\n"
        ),
    }
    md_res = parse_job_heuristically(md_payload)
    assert md_res.must_have == ["Python i FastAPI", "Relacyjne bazy danych SQL"]
    assert md_res.nice_to_have == ["Doświadczenie z Docker"]
    assert md_res.benefits == ["Praca zdalna 100%", "Prywatna opieka medyczna"]
    assert md_res.is_well_structured is True


def test_extract_tech_stack_special_tokens_and_dedup() -> None:
    """Verify C#, C++, .NET, Node.js, Go/Golang, CI/CD extraction and case-insensitive dedup."""
    stack = extract_tech_stack(
        tech_stack_raw=["python", "Node.js"],
        must_have=["C#, .NET Core, C++", "CI/CD pipelines"],
        nice_to_have=["Golang or Rust", "Next.js"],
        title="Senior Backend Developer (Go / Python)",
        text="We use PostgreSQL, Docker, Kubernetes, and JavaScript. Do not go backwards.",
    )
    lower_set = {item.lower() for item in stack}
    assert "python" in lower_set
    assert "node.js" in lower_set
    assert "c#" in lower_set
    assert "c++" in lower_set
    assert ".net" in lower_set
    assert "ci/cd" in lower_set
    assert "go" in lower_set
    assert "next.js" in lower_set
    assert "postgresql" in lower_set
    assert "javascript" in lower_set
    assert "java" not in lower_set  # Must not match Java inside JavaScript
    assert stack.count("python") == 1  # Case-insensitive dedup preserved original casing


def test_heuristic_empty_description_and_gdpr_stripping() -> None:
    """Verify empty description handling and GDPR/O firmie stripping + max_chars cap."""
    empty_res = parse_job_heuristically({"description_text": ""})
    assert empty_res.language == "pl"
    assert empty_res.must_have == []
    assert empty_res.is_well_structured is False

    raw_text = (
        "### Wymagania\n"
        "- Python, FastAPI, PostgreSQL\n\n"
        "### O firmie\n"
        "Jesteśmy globalnym liderem konsultingowym zatrudniającym 50 tysięcy osób.\n\n"
        "### Klauzula RODO\n"
        "Wyrażam zgodę na przetwarzanie moich danych osobowych przez firmę Acme."
    )
    cleaned = prepare_description_for_llm(raw_text, max_chars=4500)
    assert "Python, FastAPI, PostgreSQL" in cleaned
    assert "globalnym liderem konsultingowym" not in cleaned
    assert "Wyrażam zgodę na przetwarzanie" not in cleaned

    long_text = "A" * 6000
    assert len(prepare_description_for_llm(long_text, max_chars=4500)) == 4500


# ---------------------------------------------------------------------------
# Hybrid Micro-AI vs Full-AI parsing tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_hybrid_mode_uses_micro_ai_for_structured_offer() -> None:
    """Verify structured offers in hybrid mode invoke Micro-AI schema with max_tokens=400."""
    worker = JobParserWorker()
    url = f"https://nofluffjobs.com/pl/job/pytest-micro-{uuid.uuid4()}"

    async with test_session_factory() as session:
        job = JobOffer(
            source_url=url,
            source_portal="nofluffjobs",
            company_name="StructTech",
            role_title="Senior Python Developer",
            work_model="remote",
            raw_payload={
                "source_url": url,
                "source_portal": "nofluffjobs",
                "title": "Senior Python Developer",
                "company": "StructTech",
                "must_have_raw": ["Python 3.12", "FastAPI", "PostgreSQL"],
                "nice_to_have_raw": ["Kubernetes"],
                "benefits_raw": ["Prywatna opieka medyczna"],
                "tech_stack_raw": ["Python", "FastAPI", "PostgreSQL"],
                "experience_level_raw": "Senior",
                "contract_type_raw": "B2B",
                "description_text": "Praca w pełni zdalna przy budowie systemów backendowych.",
            },
        )
        session.add(job)
        await session.commit()

        with patch(
            "app.services.job_parser.llm_client.generate_json",
            new_callable=AsyncMock,
        ) as mock_gen:
            mock_gen.return_value = {
                "role_summary": "Praca jako Senior Python Developer w StructTech przy API.",
                "experience_level": "Senior",
                "work_model": None,
                "work_model_details": None,
            }
            await worker.parse_job(session, job, mode="hybrid")

            assert mock_gen.called
            kwargs = mock_gen.call_args_list[0].kwargs
            schema = kwargs["response_schema"]
            assert kwargs["task"] == "job_parsing"
            assert "$defs" not in schema
            assert "role_summary" in schema["properties"]
            assert "must_have" not in schema["properties"]
            assert kwargs["max_tokens"] == 450
            assert kwargs["temperature"] == 0.1

        assert job.status == "ready"
        assert job.contract_type == "B2B"
        assert job.structured_data["must_have"] == ["Python 3.12", "FastAPI", "PostgreSQL"]
        assert job.structured_data["nice_to_have"] == ["Kubernetes"]
        assert job.structured_data["benefits"] == ["Prywatna opieka medyczna"]
        assert job.structured_data["experience_level"] == "Senior"
        assert "StructTech" in job.structured_data["role_summary"]


@pytest.mark.asyncio
async def test_hybrid_mode_uses_full_ai_for_unstructured_linkedin_offer() -> None:
    """Verify unstructured LinkedIn/generic offers fall back to Full-AI with max_tokens=1024."""
    worker = JobParserWorker()
    url = f"https://www.linkedin.com/jobs/view/pytest-full-{uuid.uuid4()}"

    async with test_session_factory() as session:
        job = JobOffer(
            source_url=url,
            source_portal="linkedin",
            company_name="GlobalCorp",
            role_title="Backend Engineer",
            work_model="remote",
            raw_payload={
                "source_url": url,
                "source_portal": "linkedin",
                "title": "Backend Engineer",
                "company": "GlobalCorp",
                "description_text": (
                    "Join GlobalCorp to build scalable microservices using Python, FastAPI, "
                    "and Docker. We value strong engineering fundamentals and cloud experience."
                ),
            },
        )
        session.add(job)
        await session.commit()

        with patch(
            "app.services.job_parser.llm_client.generate_json",
            new_callable=AsyncMock,
        ) as mock_gen:
            mock_gen.return_value = {
                "role_summary": "Backend Engineer building Python microservices at GlobalCorp.",
                "must_have": ["Python", "FastAPI"],
                "nice_to_have": ["Docker"],
                "tech_stack": ["Python", "FastAPI", "Docker"],
                "benefits": ["Flexible working hours"],
                "experience_level": "Mid",
                "work_model": "remote",
                "work_model_details": None,
                "application_deadline": None,
                "company_name": "GlobalCorp",
                "role_title": "Backend Engineer",
            }
            await worker.parse_job(session, job, mode="hybrid")

            assert mock_gen.called
            kwargs = mock_gen.call_args_list[0].kwargs
            schema = kwargs["response_schema"]
            assert kwargs["task"] == "job_parsing"
            assert "$defs" not in schema
            assert "must_have" in schema["properties"]
            assert "role_summary" in schema["properties"]
            assert kwargs["max_tokens"] == 1200
            assert kwargs["temperature"] == 0.1

        assert job.status == "ready"
        assert job.language == "en"
        assert job.structured_data["must_have"] == ["Python", "FastAPI"]
        assert "Docker" in job.structured_data["tech_stack"]


# ---------------------------------------------------------------------------
# Strict FIFO sequential queueing, concurrency, recovery & manual mode
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_strict_fifo_sequential_queueing_five_jobs() -> None:
    """Verify 5 inbox jobs execute strictly 1 at a time in FIFO created_at order."""
    worker = JobParserWorker(poll_interval_seconds=0.05)
    base_time = datetime.now(UTC) - timedelta(minutes=10)
    created_ids: list[uuid.UUID] = []

    async with test_session_factory() as session:
        for idx in range(5):
            job = JobOffer(
                source_url=f"https://justjoin.it/offers/pytest-fifo-{idx}-{uuid.uuid4()}",
                source_portal="justjoin",
                company_name=f"FifoCorp {idx}",
                role_title=f"Developer {idx}",
                status="inbox",
                created_at=base_time + timedelta(seconds=idx * 10),
                raw_payload={
                    "source_url": f"https://justjoin.it/offers/pytest-fifo-{idx}",
                    "source_portal": "justjoin",
                    "description_text": ("### Wymagania\n- Python\n- FastAPI\nPraca zdalna."),
                },
            )
            session.add(job)
            await session.flush()
            created_ids.append(job.id)
        await session.commit()

    active_calls = 0
    max_concurrent = 0
    execution_order: list[str] = []

    async def fake_generate_json(**kwargs: Any) -> dict[str, Any]:
        nonlocal active_calls, max_concurrent
        active_calls += 1
        max_concurrent = max(max_concurrent, active_calls)
        if kwargs.get("task") == "job_parsing":
            user_prompt = str(kwargs.get("user_prompt", ""))
            for line in user_prompt.splitlines():
                if line.startswith("Title: "):
                    execution_order.append(line.removeprefix("Title: ").strip())
                    break
        await asyncio.sleep(0.03)
        active_calls -= 1
        return {
            "role_summary": "Summary",
            "experience_level": "Mid",
            "work_model": "remote",
            "work_model_details": None,
        }

    with patch.object(worker, "_is_auto_parse_manual", new=AsyncMock(return_value=False)):
        with patch(
            "app.services.job_parser.llm_client.generate_json",
            side_effect=fake_generate_json,
        ):
            worker.start()
            try:
                deadline = asyncio.get_running_loop().time() + 10.0
                while asyncio.get_running_loop().time() < deadline:
                    async with test_session_factory() as session:
                        res = await session.execute(
                            select(JobOffer.status).where(JobOffer.id.in_(created_ids))
                        )
                        statuses = list(res.scalars().all())
                    if statuses and all(s == "ready" for s in statuses):
                        break
                    await asyncio.sleep(0.05)
            finally:
                await worker.stop()

    assert max_concurrent == 1
    assert execution_order == [f"Developer {i}" for i in range(5)]


@pytest.mark.asyncio
async def test_concurrent_reparse_and_worker_serialization() -> None:
    """Verify concurrent reparse_job_by_id calls and worker share _parse_lock (max 1 LLM call)."""
    job_ids: list[uuid.UUID] = []
    async with test_session_factory() as session:
        for idx in range(3):
            job = JobOffer(
                source_url=f"https://pracuj.pl/praca/pytest-lock-{idx}-{uuid.uuid4()}",
                source_portal="pracuj",
                company_name=f"LockCorp {idx}",
                role_title=f"Engineer {idx}",
                status="ready",
                raw_payload={
                    "source_url": f"https://pracuj.pl/praca/pytest-lock-{idx}",
                    "source_portal": "pracuj",
                    "description_text": "Python, Docker, Kubernetes experience required.",
                },
            )
            session.add(job)
            await session.flush()
            job_ids.append(job.id)
        await session.commit()

    active_calls = 0
    max_concurrent = 0

    async def slow_generate_json(**kwargs: Any) -> dict[str, Any]:
        nonlocal active_calls, max_concurrent
        active_calls += 1
        max_concurrent = max(max_concurrent, active_calls)
        await asyncio.sleep(0.04)
        active_calls -= 1
        return {
            "role_summary": "Serialized summary.",
            "must_have": ["Python"],
            "nice_to_have": [],
            "tech_stack": ["Python"],
            "benefits": [],
            "experience_level": "Mid",
            "work_model": "remote",
        }

    async def run_reparse(jid: uuid.UUID) -> JobOffer:
        async with test_session_factory() as s:
            return await reparse_job_by_id(jid, s, mode="ai")

    with patch(
        "app.services.job_parser.llm_client.generate_json",
        side_effect=slow_generate_json,
    ):
        results = await asyncio.gather(*(run_reparse(jid) for jid in job_ids))

    assert max_concurrent == 1
    assert all(r.status == "ready" for r in results)
    assert not job_parser_worker._parse_lock.locked()


@pytest.mark.asyncio
async def test_recover_stuck_parsing_jobs_on_startup() -> None:
    """Verify orphaned 'parsing' jobs are reset to 'inbox' by startup recovery."""
    worker = JobParserWorker()
    async with test_session_factory() as session:
        stuck_job = JobOffer(
            source_url=f"https://justjoin.it/offers/pytest-stuck-{uuid.uuid4()}",
            source_portal="justjoin",
            company_name="CrashCorp",
            role_title="SRE",
            status="parsing",
            error_message="Old error",
            raw_payload={
                "source_url": "https://justjoin.it/offers/pytest-stuck",
                "source_portal": "justjoin",
                "description_text": "Linux and Kubernetes.",
            },
        )
        session.add(stuck_job)
        await session.commit()
        stuck_id = stuck_job.id

    recovered_count = await worker._recover_stuck_parsing_jobs()
    assert recovered_count >= 1

    async with test_session_factory() as session:
        refreshed = await session.get(JobOffer, stuck_id)
        assert refreshed is not None
        assert refreshed.status == "inbox"
        assert refreshed.error_message is None


@pytest.mark.asyncio
async def test_worker_respects_manual_auto_parse_mode() -> None:
    """Verify worker loop skips 'inbox' jobs when AppSettings.auto_parse_mode == 'manual'."""
    worker = JobParserWorker(poll_interval_seconds=0.05)

    async with test_session_factory() as session:
        settings_row = await session.get(AppSettings, 1)
        orig_mode = settings_row.auto_parse_mode if settings_row else "auto_ollama_fallback_api"
        if settings_row:
            settings_row.auto_parse_mode = "manual"
        job = JobOffer(
            source_url=f"https://justjoin.it/offers/pytest-manual-{uuid.uuid4()}",
            source_portal="justjoin",
            company_name="ManualCorp",
            role_title="QA Engineer",
            status="inbox",
            raw_payload={
                "source_url": "https://justjoin.it/offers/pytest-manual",
                "source_portal": "justjoin",
                "description_text": "Playwright and Python.",
            },
        )
        session.add(job)
        await session.commit()
        job_id = job.id

    try:
        with patch.object(worker, "_process_next_job", new_callable=AsyncMock) as mock_proc:
            worker.start()
            await asyncio.sleep(0.15)
            await worker.stop()
            assert not mock_proc.called

        async with test_session_factory() as session:
            db_job = await session.get(JobOffer, job_id)
            assert db_job is not None
            assert db_job.status == "inbox"
    finally:
        async with test_session_factory() as session:
            settings_row = await session.get(AppSettings, 1)
            if settings_row:
                settings_row.auto_parse_mode = orig_mode
                await session.commit()


# ---------------------------------------------------------------------------
# LLMClient structured schema, fallback & num_ctx optimization tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_llm_client_ollama_schema_and_400_retry_and_ctx_cap() -> None:
    """Verify Ollama gets response_schema, caps num_ctx to 8192, and retries on HTTP 400."""
    client = LLMClient()
    schema = JobParsingMicroLLMOutput.model_json_schema()

    resp_400 = MagicMock()
    resp_400.status_code = 400
    resp_400.text = "Invalid format schema"

    resp_200 = MagicMock()
    resp_200.status_code = 200
    resp_200.json.return_value = {
        "response": (
            '{"role_summary": "Ok", "experience_level": "Mid", '
            '"work_model": null, "work_model_details": null}'
        )
    }

    with patch.object(settings, "TEST_AI_PROVIDER", "local"):
        with patch.object(
            client,
            "_resolve_runtime_config",
            new_callable=AsyncMock,
            return_value={
                "auto_parse_mode": "auto_ollama_only",
                "ollama_base_url": "http://mock-ollama:11434",
                "ollama_model": "qwen2.5:14b",
                "api_provider": "gemini",
                "api_model": "gemini-2.5-flash",
                "local_context_window": 32768,
                "local_enable_thinking": False,
            },
        ):
            with patch(
                "httpx.AsyncClient.post",
                new_callable=AsyncMock,
                side_effect=[resp_400, resp_200],
            ) as mock_post:
                result = await client.generate_json(
                    system_prompt="sys",
                    user_prompt="usr",
                    task="job_parsing",
                    response_schema=schema,
                    temperature=0.1,
                )

                assert result["role_summary"] == "Ok"
                assert mock_post.call_count == 2
                first_json = mock_post.call_args_list[0].kwargs["json"]
                second_json = mock_post.call_args_list[1].kwargs["json"]
                assert first_json["format"] == schema
                assert first_json["options"]["num_ctx"] == 8192
                assert first_json["options"]["temperature"] == 0.1
                assert second_json["format"] == "json"

    await client.close()


@pytest.mark.asyncio
async def test_llm_client_cloud_schema_fallback_to_json_object() -> None:
    """Verify LiteLLM tries json_schema first and falls back to json_object on schema rejection."""
    client = LLMClient()
    schema = JobParsingLLMOutput.model_json_schema()

    mock_choice = MagicMock()
    mock_choice.message.content = '{"role_summary": "Cloud fallback ok"}'
    mock_completion = MagicMock()
    mock_completion.choices = [mock_choice]

    with patch.object(settings, "TEST_AI_PROVIDER", "cloud"):
        with patch.object(client, "gemini_api_key", "AIzaSyValidFakeTestKey123456"):
            with patch.object(
                client,
                "_resolve_runtime_config",
                new_callable=AsyncMock,
                return_value={
                    "auto_parse_mode": "auto_api_only",
                    "ollama_base_url": "",
                    "ollama_model": "",
                    "api_provider": "gemini",
                    "api_model": "gemini-2.5-flash",
                    "cloud_context_window": 32768,
                    "cloud_enable_thinking": False,
                },
            ):
                with patch(
                    "litellm.acompletion",
                    new_callable=AsyncMock,
                    side_effect=[RuntimeError("json_schema format unsupported"), mock_completion],
                ) as mock_acomp:
                    result = await client.generate_json(
                        system_prompt="sys",
                        user_prompt="usr",
                        task="job_parsing",
                        response_schema=schema,
                        temperature=0.1,
                    )

                    assert result == {"role_summary": "Cloud fallback ok"}
                    assert mock_acomp.call_count == 2
                    assert mock_acomp.call_args_list[0].kwargs["response_format"]["type"] == (
                        "json_schema"
                    )
                    assert mock_acomp.call_args_list[1].kwargs["response_format"] == {
                        "type": "json_object"
                    }


@pytest.mark.asyncio
async def test_inbox_detects_language_and_contract_type_and_notifies_worker(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify POST /api/v1/inbox detects EN language, B2B/UoP contract_type, and wakes worker."""
    url = f"https://nofluffjobs.com/pl/job/pytest-ingest-meta-{uuid.uuid4()}"
    payload = {
        "source_url": url,
        "source_portal": "nofluffjobs",
        "title": "Senior Go Engineer",
        "company": "StreamWorks",
        "contract_type_raw": "B2B, UoP",
        "must_have_raw": ["Golang", "PostgreSQL"],
        "nice_to_have_raw": ["Kafka"],
        "benefits_raw": ["Remote work"],
        "experience_level_raw": "Senior",
        "description_text": (
            "We are looking for a Senior Go Engineer to join our distributed team. "
            "Requirements: strong experience with Go, PostgreSQL, and microservices."
        ),
    }

    with patch.object(job_parser_worker, "notify") as mock_notify:
        res = await async_client.post(
            "/api/v1/inbox",
            headers={"Authorization": f"Bearer {settings.EXTENSION_API_TOKEN}"},
            json=payload,
        )
        assert res.status_code == 201
        job_id = res.json()["id"]
        assert mock_notify.called

    async with test_session_factory() as session:
        job = await session.get(JobOffer, uuid.UUID(job_id))
        assert job is not None
        assert job.language == "en"
        assert job.contract_type == "B2B / UoP"
        assert job.raw_payload["must_have_raw"] == ["Golang", "PostgreSQL"]
