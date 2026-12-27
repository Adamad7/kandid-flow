"""Tests for manual generic job offer creation, partial unique URL rules, and Full-AI parsing."""

import uuid
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from sqlalchemy import delete

from app.config import settings
from app.models.job import JobOffer
from app.schemas.job import JobParsingLLMOutput
from app.services.heuristic_job_parser import extract_salary_from_text
from app.services.job_parser import JobParserWorker
from tests.conftest import test_session_factory


async def _cleanup_jobs(job_ids: list[uuid.UUID | str]) -> None:
    if not job_ids:
        return
    uuids = [uuid.UUID(str(jid)) for jid in job_ids]
    async with test_session_factory() as session:
        await session.execute(delete(JobOffer).where(JobOffer.id.in_(uuids)))
        await session.commit()


@pytest.mark.asyncio
async def test_manual_job_creation_full_and_minimal(async_client: httpx.AsyncClient) -> None:
    """Verify POST /api/v1/jobs with all fields and with only description_text."""
    created_ids: list[str] = []
    try:
        # 1. Full manual payload with bare domain auto-prefixing
        full_payload = {
            "role_title": "  Python AI Engineer  ",
            "company_name": "  ManualTest Labs  ",
            "salary_min": 14000,
            "salary_max": 18000,
            "salary_currency": "eur",
            "salary_period": "month",
            "rating": 4,
            "description_text": "Szukamy Python AI Engineera ze znajomością FastAPI i Docker.",
            "source_url": "facebook.com/groups/it-jobs/posts/12345",
            "source_name": "  Facebook Grupa IT  ",
            "notes": "  Polecenie od znajomego  ",
        }
        res_full = await async_client.post("/api/v1/jobs", json=full_payload)
        assert res_full.status_code == 201
        data_full = res_full.json()
        created_ids.append(data_full["id"])

        assert data_full["source_portal"] == "generic"
        assert data_full["source_url"] == "https://facebook.com/groups/it-jobs/posts/12345"
        assert data_full["source_name"] == "Facebook Grupa IT"
        assert data_full["role_title"] == "Python AI Engineer"
        assert data_full["company_name"] == "ManualTest Labs"
        assert data_full["salary_min"] == 14000
        assert data_full["salary_max"] == 18000
        assert data_full["salary_currency"] == "EUR"
        assert data_full["salary_period"] == "month"
        assert data_full["rating"] == 4
        assert data_full["notes"] == "Polecenie od znajomego"
        assert data_full["status"] == "inbox"
        assert data_full["raw_payload"]["custom_metadata"]["extra_info"] == "manual_web_entry"

        # 2. Minimal payload with ONLY description_text
        minimal_payload = {
            "description_text": (
                "Poszukujemy Senior Backend Developera (Python, PostgreSQL) do zespołu fintech."
            )
        }
        res_min = await async_client.post("/api/v1/jobs", json=minimal_payload)
        assert res_min.status_code == 201
        data_min = res_min.json()
        created_ids.append(data_min["id"])

        assert data_min["source_portal"] == "generic"
        assert data_min["source_url"] is None
        assert data_min["source_name"] is None
        assert data_min["role_title"] is None
        assert data_min["company_name"] is None
        assert data_min["salary_min"] is None
        assert data_min["salary_max"] is None
        assert data_min["status"] == "inbox"
    finally:
        await _cleanup_jobs(created_ids)


@pytest.mark.asyncio
async def test_manual_job_creation_validation_errors(async_client: httpx.AsyncClient) -> None:
    """Verify 422 responses for empty offer, inverted salary bounds, and disallowed URL schemes."""
    res_empty = await async_client.post(
        "/api/v1/jobs",
        json={"description_text": "   ", "role_title": "   "},
    )
    assert res_empty.status_code == 422

    res_salary = await async_client.post(
        "/api/v1/jobs",
        json={
            "role_title": "Backend Engineer",
            "salary_min": 20000,
            "salary_max": 10000,
        },
    )
    assert res_salary.status_code == 422

    res_xss_url = await async_client.post(
        "/api/v1/jobs",
        json={
            "role_title": "Security Engineer",
            "source_url": "javascript:alert(1)",
        },
    )
    assert res_xss_url.status_code == 422

    res_data_url = await async_client.post(
        "/api/v1/jobs",
        json={
            "role_title": "Security Engineer",
            "source_url": "data:text/html,<script>alert(1)</script>",
        },
    )
    assert res_data_url.status_code == 422


@pytest.mark.asyncio
async def test_generic_allows_duplicate_or_null_source_urls(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify multiple generic offers can share source_url or have None via /jobs & /inbox."""
    created_ids: list[str] = []
    headers = {"Authorization": f"Bearer {settings.EXTENSION_API_TOKEN}"}
    shared_group_url = f"https://facebook.com/groups/pytest-offers-{uuid.uuid4()}"

    try:
        # 1. Two distinct generic offers with the SAME source_url via POST /api/v1/jobs
        res_j1 = await async_client.post(
            "/api/v1/jobs",
            json={
                "role_title": f"Frontend Dev {uuid.uuid4().hex[:6]}",
                "source_url": shared_group_url,
                "source_name": "Facebook Group",
            },
        )
        res_j2 = await async_client.post(
            "/api/v1/jobs",
            json={
                "role_title": f"Backend Dev {uuid.uuid4().hex[:6]}",
                "source_url": shared_group_url,
                "source_name": "Facebook Group",
            },
        )
        assert res_j1.status_code == 201
        assert res_j2.status_code == 201
        created_ids.extend([res_j1.json()["id"], res_j2.json()["id"]])
        assert res_j1.json()["id"] != res_j2.json()["id"]

        # 2. Two distinct generic offers with the SAME source_url via POST /api/v1/inbox
        res_i1 = await async_client.post(
            "/api/v1/inbox",
            headers=headers,
            json={
                "source_portal": "generic",
                "source_url": shared_group_url,
                "source_name": "Grupa Praca IT",
                "title": f"Inbox Offer A {uuid.uuid4().hex[:6]}",
                "description_text": "Oferta A z tej samej grupy.",
            },
        )
        res_i2 = await async_client.post(
            "/api/v1/inbox",
            headers=headers,
            json={
                "source_portal": "generic",
                "source_url": shared_group_url,
                "source_name": "Grupa Praca IT",
                "title": f"Inbox Offer B {uuid.uuid4().hex[:6]}",
                "description_text": "Oferta B z tej samej grupy.",
            },
        )
        assert res_i1.status_code == 201
        assert res_i2.status_code == 201
        created_ids.extend([res_i1.json()["id"], res_i2.json()["id"]])
        assert res_i1.json()["id"] != res_i2.json()["id"]

        # 3. Two generic offers with source_url=None via POST /api/v1/jobs and POST /api/v1/inbox
        res_null_1 = await async_client.post(
            "/api/v1/jobs",
            json={"description_text": f"Anonimowa oferta bez URL {uuid.uuid4().hex[:6]}"},
        )
        res_null_2 = await async_client.post(
            "/api/v1/inbox",
            headers=headers,
            json={
                "source_portal": "generic",
                "source_url": None,
                "source_name": "Wklejony tekst",
                "description_text": f"Druga oferta bez URL {uuid.uuid4().hex[:6]}",
            },
        )
        assert res_null_1.status_code == 201
        assert res_null_2.status_code == 201
        created_ids.extend([res_null_1.json()["id"], res_null_2.json()["id"]])
        assert res_null_1.json()["id"] != res_null_2.json()["id"]
    finally:
        await _cleanup_jobs(created_ids)


@pytest.mark.asyncio
async def test_full_ai_parsing_for_generic_pasted_offer_and_preservation() -> None:
    """Verify generic offers force Full-AI, fill fields, never invent salary, keep user data."""
    worker = JobParserWorker()
    created_ids: list[uuid.UUID] = []

    try:
        async with test_session_factory() as session:
            # Case A: Entire offer pasted in description_text with 'Wymagania:' bullets
            # Must STILL force Full-AI (not Micro-AI) because source_portal == 'generic'
            job_a = JobOffer(
                source_url=None,
                source_portal="generic",
                source_name="Facebook",
                company_name=None,
                role_title=None,
                status="inbox",
                raw_payload={
                    "source_url": None,
                    "source_portal": "generic",
                    "source_name": "Facebook",
                    "description_text": (
                        "O firmie:\n"
                        "Acme Cloud Sp. z o.o. tworzy platformy AI.\n\n"
                        "Stanowisko: Senior Python Developer\n"
                        "Lokalizacja: Kraków / praca hybrydowa (2 dni w tygodniu w biurze)\n"
                        "Wynagrodzenie: 18 000 - 24 000 PLN netto B2B\n\n"
                        "Wymagania:\n"
                        "- Python 3.12\n"
                        "- FastAPI i PostgreSQL\n"
                        "- Docker i Kubernetes\n"
                    ),
                },
            )
            session.add(job_a)
            await session.commit()
            created_ids.append(job_a.id)

            with patch(
                "app.services.job_parser.llm_client.generate_json",
                new_callable=AsyncMock,
            ) as mock_gen_a:
                mock_gen_a.return_value = {
                    "role_summary": (
                        "Senior Python Developer w Acme Cloud rozwijający platformy AI."
                    ),
                    "must_have": ["Python 3.12", "FastAPI", "PostgreSQL"],
                    "nice_to_have": ["Kubernetes"],
                    "tech_stack": ["Python", "FastAPI", "PostgreSQL", "Docker", "Kubernetes"],
                    "benefits": ["Karta sportowa"],
                    "experience_level": "Senior",
                    "work_model": "hybrid",
                    "work_model_details": "2 dni w tygodniu w biurze",
                    "application_deadline": None,
                    "company_name": "Acme Cloud Sp. z o.o.",
                    "role_title": "Senior Python Developer",
                    "salary_min": "18 000",
                    "salary_max": "24k",
                    "salary_currency": "zł",
                    "salary_period": "miesięcznie",
                    "locations": ["Kraków", "Remote", "Polska"],
                    "contract_type": "B2B",
                }
                await worker.parse_job(session, job_a, mode="hybrid")

                assert mock_gen_a.called
                call_kwargs = mock_gen_a.call_args_list[0].kwargs
                schema = call_kwargs["response_schema"]
                assert "$defs" not in schema
                assert "must_have" in schema["properties"]
                assert "company_name" in schema["properties"]
                assert "salary_min" in schema["properties"]
                assert call_kwargs["max_tokens"] >= 1200
                # About us section must NOT be stripped when company_name is missing
                assert "Acme Cloud Sp. z o.o." in call_kwargs["user_prompt"]

            assert job_a.status == "ready"
            assert job_a.role_title == "Senior Python Developer"
            assert job_a.company_name == "Acme Cloud Sp. z o.o."
            assert job_a.salary_min == 18000
            assert job_a.salary_max == 24000
            assert job_a.salary_currency == "PLN"
            assert job_a.salary_period == "month"
            assert job_a.locations == ["Kraków"]
            assert job_a.contract_type == "B2B"
            assert job_a.work_model == "hybrid"

            # Case B: No salary in text/AI, plus user-supplied fields must NOT be overwritten
            job_b = JobOffer(
                source_url=None,
                source_portal="generic",
                company_name="UserCompany",
                role_title="UserRole",
                salary_min=10000,
                salary_max=15000,
                salary_currency="EUR",
                salary_period="month",
                locations=["Gdańsk"],
                contract_type="UoP",
                status="inbox",
                raw_payload={
                    "source_url": None,
                    "source_portal": "generic",
                    "title": "UserRole",
                    "company": "UserCompany",
                    "description_text": (
                        "Szukamy programisty z 3-5 lat doświadczenia do zespołu 10 osób."
                    ),
                },
            )
            session.add(job_b)
            await session.commit()
            created_ids.append(job_b.id)

            with patch(
                "app.services.job_parser.llm_client.generate_json",
                new_callable=AsyncMock,
            ) as mock_gen_b:
                mock_gen_b.return_value = {
                    "role_summary": "Programista w firmie UserCompany.",
                    "must_have": ["Programowanie"],
                    "nice_to_have": [],
                    "tech_stack": [],
                    "benefits": [],
                    "experience_level": "Mid",
                    "work_model": "remote",
                    "work_model_details": None,
                    "application_deadline": None,
                    "company_name": "HallucinatedCorp",
                    "role_title": "HallucinatedTitle",
                    "salary_min": 99999,
                    "salary_max": 120000,
                    "salary_currency": "USD",
                    "salary_period": "hour",
                    "locations": ["Warszawa"],
                    "contract_type": "B2B",
                }
                await worker.parse_job(session, job_b, mode="hybrid")
                assert mock_gen_b.called

            assert job_b.company_name == "UserCompany"
            assert job_b.role_title == "UserRole"
            assert job_b.salary_min == 10000
            assert job_b.salary_max == 15000
            assert job_b.salary_currency == "EUR"
            assert job_b.salary_period == "month"
            assert job_b.locations == ["Gdańsk"]
            assert job_b.contract_type == "UoP"

            # Case C: Missing salary in both offer text and AI output leaves salary as None
            job_c = JobOffer(
                source_url=None,
                source_portal="generic",
                status="inbox",
                raw_payload={
                    "source_url": None,
                    "source_portal": "generic",
                    "description_text": (
                        "Oferta pracy z 2026 roku, wymagane 2-3 lata doświadczenia."
                    ),
                },
            )
            session.add(job_c)
            await session.commit()
            created_ids.append(job_c.id)

            with patch(
                "app.services.job_parser.llm_client.generate_json",
                new_callable=AsyncMock,
            ) as mock_gen_c:
                mock_gen_c.return_value = {
                    "role_summary": "Oferta pracy bez widełek płacowych.",
                    "must_have": ["Doświadczenie 2-3 lata"],
                    "nice_to_have": [],
                    "tech_stack": [],
                    "benefits": [],
                    "experience_level": "Mid",
                    "work_model": None,
                    "work_model_details": None,
                    "application_deadline": None,
                    "company_name": "brak",
                    "role_title": "null",
                    "salary_min": None,
                    "salary_max": None,
                    "salary_currency": None,
                    "salary_period": None,
                    "locations": ["remote", "Polska"],
                    "contract_type": "nie podano",
                }
                await worker.parse_job(session, job_c, mode="hybrid")

            assert job_c.salary_min is None
            assert job_c.salary_max is None
            assert job_c.company_name is None
            assert job_c.role_title is None
            assert job_c.locations == []
            assert job_c.contract_type is None
    finally:
        await _cleanup_jobs(created_ids)


def test_extract_salary_from_text_formats() -> None:
    """Verify deterministic salary parser across PL/EN formats and false-positive guards."""
    assert extract_salary_from_text("Wynagrodzenie: 8 000 - 12 000 PLN brutto") == (
        8000,
        12000,
        "PLN",
        "month",
    )
    assert extract_salary_from_text("Widełki 8000-12000 zł") == (8000, 12000, "PLN", "month")
    assert extract_salary_from_text("Stawka: 8-12k PLN") == (8000, 12000, "PLN", "month")
    assert extract_salary_from_text("Oferujemy 8k - 12k zł B2B") == (8000, 12000, "PLN", "month")
    assert extract_salary_from_text("100 - 150 PLN/h netto") == (100, 150, "PLN", "hour")
    assert extract_salary_from_text("Stawka 120 zł/godz") == (120, 120, "PLN", "hour")
    assert extract_salary_from_text("600-800 PLN/dzień") == (600, 800, "PLN", "day")
    assert extract_salary_from_text("Salary: 4000-5500 EUR") == (4000, 5500, "EUR", "month")
    assert extract_salary_from_text("Budżet od 7000 PLN") == (7000, None, "PLN", "month")
    assert extract_salary_from_text("Budżet do 10000 zł") == (None, 10000, "PLN", "month")

    # Non-salary numbers must return all Nones
    assert extract_salary_from_text("Rok 2025, projekt na 2024-2026") == (None, None, None, None)
    assert extract_salary_from_text("Wymagane 2-3 lata doświadczenia, zespół 8-12 osób") == (
        None,
        None,
        None,
        None,
    )


def test_job_parsing_llm_output_resilient_coercions() -> None:
    """Verify JobParsingLLMOutput normalizes messy LLM salary, currency, period, and locations."""
    parsed = JobParsingLLMOutput.model_validate(
        {
            "role_summary": "Summary",
            "salary_min": "15k",
            "salary_max": "10 000",
            "salary_currency": "złotych",
            "salary_period": "godz.",
            "locations": ["Wrocław", "zdalnie", "wrocław", "Polska", "Poznań"],
            "company_name": "brak",
            "role_title": "  Data Engineer  ",
            "contract_type": "N/A",
        }
    )
    assert parsed.salary_min == 10000
    assert parsed.salary_max == 15000
    assert parsed.salary_currency == "PLN"
    assert parsed.salary_period == "hour"
    assert parsed.locations == ["Wrocław", "Poznań"]
    assert parsed.company_name is None
    assert parsed.role_title == "Data Engineer"
    assert parsed.contract_type is None
