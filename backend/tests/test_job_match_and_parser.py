"""Tests for optimized single-pass AI job parsing, compact digest, and candidate match endpoint."""

from typing import Any
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient

from app.models.candidate import CandidateProfile
from app.models.job import JobOffer
from app.services.job_match_service import (
    build_compact_candidate_digest,
    build_strict_job_parsing_schema,
)
from app.services.job_parser import job_parser_worker
from tests.conftest import test_session_factory


def test_build_compact_candidate_digest_strips_noise_and_respects_budget() -> None:
    """Digest omits RODO/interests/empty sections and keeps signal-rich skills and projects."""
    profile = CandidateProfile(
        full_name="Jan Testowy",
        contact_info={"email": "secret@example.com", "phone": "+48 123 456 789"},
        sections=[
            {"id": "summary", "type": "summary", "title": "O mnie", "content": "Python Developer"},
            {
                "id": "skills",
                "type": "skills",
                "title": "Umiejętności",
                "items": [{"category": "Backend", "skills": ["Python", "FastAPI", "PostgreSQL"]}],
            },
            {
                "id": "projects",
                "type": "projects",
                "title": "Projekty",
                "items": [
                    {
                        "name": "KandidFlow",
                        "technologies": ["FastAPI", "React"],
                        "description": "System ATS do śledzenia rekrutacji.",
                    }
                ],
            },
            {
                "id": "interests",
                "type": "interests",
                "title": "Zainteresowania",
                "content": "Góry i rowery",
            },
            {
                "id": "clause",
                "type": "clause",
                "title": "Klauzula",
                "content": "Wyrażam zgodę na przetwarzanie danych osobowych RODO.",
            },
        ],
    )

    digest = build_compact_candidate_digest(profile, max_chars=1500)
    assert "Python" in digest
    assert "FastAPI" in digest
    assert "KandidFlow" in digest
    assert "RODO" not in digest
    assert "Góry i rowery" not in digest
    assert "secret@example.com" not in digest


def test_build_strict_job_parsing_schema_is_flat_and_minimal() -> None:
    """Dynamic job parsing schema omits $defs/$ref and requests only missing fields + match."""
    schema = build_strict_job_parsing_schema(
        requested_fields=["role_summary", "work_model"],
        include_match_report=True,
    )

    assert "$defs" not in schema
    assert "$ref" not in str(schema)
    assert set(schema["properties"].keys()) == {"role_summary", "work_model", "match_report"}
    assert "salary_min" not in schema["properties"]
    assert "company_name" not in schema["properties"]
    assert schema["additionalProperties"] is False


@pytest.mark.asyncio
async def test_parse_job_single_pass_persists_match_report_with_timestamp(
    sample_job_offer: JobOffer,
) -> None:
    """Single-pass AI parsing populates both structured_data and job.match_report.generated_at."""
    llm_payload: dict[str, Any] = {
        "role_summary": "Rola Python Backend Engineer w zespole produktowym.",
        "must_have": ["Python 3.12", "FastAPI", "PostgreSQL"],
        "nice_to_have": ["Docker"],
        "tech_stack": ["Python", "FastAPI", "PostgreSQL", "Docker"],
        "benefits": ["Praca zdalna"],
        "experience_level": "Mid",
        "match_report": {
            "overall_score": 88,
            "positioning_summary": "Bardzo dobre dopasowanie do wymagań backendowych.",
            "matched_keywords": ["Python", "FastAPI", "Docker"],
            "missing_requirements": ["Kubernetes"],
            "requirement_mappings": [
                {
                    "requirement": "Python & FastAPI",
                    "evidence": "Doświadczenie w budowie API REST w bazie wiedzy.",
                    "status": "matched",
                }
            ],
            "recommendations": ["Podkreśl projekty z FastAPI i PostgreSQL w CV."],
        },
    }

    mock_gen = AsyncMock(return_value=llm_payload)
    async with test_session_factory() as db_session:
        job = await db_session.get(JobOffer, sample_job_offer.id)
        assert job is not None
        with (
            patch("app.services.job_parser.llm_client.generate_json", mock_gen),
            patch(
                "app.services.job_parser.llm_client.get_effective_model_profile",
                AsyncMock(
                    return_value={
                        "kind": "cloud",
                        "provider": "gemini",
                        "model_id": "gemini-2.5-flash",
                        "context_window": 1000000,
                    }
                ),
            ),
        ):
            await job_parser_worker.parse_job(db_session, job, mode="ai")

        assert mock_gen.await_count == 1
        assert job.status == "ready"
        assert job.structured_data is not None
        assert job.match_report is not None
        assert job.match_report["overall_score"] == 88
        assert job.match_report["generated_at"] is not None

        # Verify already-known fields (company_name, role_title) were omitted from schema
        sent_schema = mock_gen.call_args.kwargs["response_schema"]
        assert "match_report" in sent_schema["properties"]
        assert "company_name" not in sent_schema["properties"]
        assert "role_title" not in sent_schema["properties"]


@pytest.mark.asyncio
async def test_recalculate_match_endpoint_updates_job_match_report(
    async_client: AsyncClient,
    sample_job_offer: JobOffer,
) -> None:
    """POST /api/v1/jobs/{id}/recalculate-match manually refreshes match_report."""
    llm_match: dict[str, Any] = {
        "overall_score": 76,
        "positioning_summary": "Solidne pokrycie fundamentów backendowych.",
        "matched_keywords": ["Python", "Docker"],
        "missing_requirements": ["Terraform"],
        "requirement_mappings": [
            {
                "requirement": "Docker",
                "evidence": "Konteneryzacja usług w bazie wiedzy.",
                "status": "matched",
            }
        ],
        "recommendations": ["Przygotuj przykłady automatyzacji w Dockerze."],
    }

    with (
        patch(
            "app.services.job_match_service.llm_client.generate_json",
            AsyncMock(return_value=llm_match),
        ),
        patch(
            "app.services.job_match_service.llm_client.get_effective_model_profile",
            AsyncMock(
                return_value={
                    "kind": "cloud",
                    "provider": "gemini",
                    "model_id": "gemini-2.5-flash",
                    "context_window": 1000000,
                }
            ),
        ),
    ):
        resp = await async_client.post(f"/api/v1/jobs/{sample_job_offer.id}/recalculate-match")

    assert resp.status_code == 200
    data = resp.json()
    assert data["match_report"] is not None
    assert data["match_report"]["overall_score"] == 76
    assert data["match_report"]["generated_at"] is not None
    assert "Python" in data["match_report"]["matched_keywords"]
