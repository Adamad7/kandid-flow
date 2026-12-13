"""Tests for LinkedIn URL canonicalization, heuristic parsing, and inbox ingestion."""

from __future__ import annotations

import uuid
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from sqlalchemy import delete

from app.config import settings
from app.models.job import JobOffer
from app.schemas.job import JobParsingLLMOutput, JobParsingMicroLLMOutput
from app.services.heuristic_job_parser import (
    parse_job_heuristically,
    prepare_description_for_llm,
)
from app.services.job_parser import canonicalize_url
from app.services.llm_client import LLMClient
from tests.conftest import test_session_factory


def test_linkedin_url_canonicalization() -> None:
    """Verify LinkedIn full-screen, slugged, search, search-results, and collections URLs."""
    # Full-screen view with tracking query params
    assert (
        canonicalize_url(
            "https://www.linkedin.com/jobs/view/4495208268/"
            "?alternateChannel=search&eBP=CwEAAAGiRl7k6usu&refId=abc&trackingId=xyz"
        )
        == "https://www.linkedin.com/jobs/view/4495208268"
    )

    # Regional subdomain + slugged job path
    assert (
        canonicalize_url(
            "https://pl.linkedin.com/jobs/view/flutter-developer-at-dataannotation-4495208268/"
            "?position=1&pageNum=0&trk=public_jobs_jserp-result_search-card"
        )
        == "https://www.linkedin.com/jobs/view/4495208268"
    )

    # Collections / recommended split-view with currentJobId
    assert (
        canonicalize_url(
            "https://www.linkedin.com/jobs/collections/recommended/"
            "?currentJobId=4466518658&discover=recommended"
        )
        == "https://www.linkedin.com/jobs/view/4466518658"
    )

    # New SDUI search-results split-view with currentJobId
    assert (
        canonicalize_url(
            "https://www.linkedin.com/jobs/search-results/"
            "?currentJobId=4466518658&keywords=praktyki&origin=JOBS_HOME_SEARCH_BUTTON"
        )
        == "https://www.linkedin.com/jobs/view/4466518658"
    )

    # Legacy search split-view with currentJobId
    assert (
        canonicalize_url("https://www.linkedin.com/jobs/search/?currentJobId=4466518658&f_WT=2")
        == "https://www.linkedin.com/jobs/view/4466518658"
    )


def test_linkedin_heuristics_fullscreen_en_and_list_pl() -> None:
    """Verify heuristic parsing on DataAnnotation (EN) and Erste Bank (PL) LinkedIn structures."""
    en_payload = {
        "source_portal": "linkedin",
        "title": "Flutter Developer - AI Trainer",
        "company": "DataAnnotation",
        "work_model": "remote",
        "description_text": (
            "### About The Role\n\n"
            "We are looking for existing software engineers.\n\n"
            "### Advantages Of Contracting With Us\n\n"
            "• Work on your own schedule.\n"
            "• Projects are paid hourly starting at $50-$100+/hr.\n\n"
            "### Qualifications\n\n"
            "• Fluency in English (native or bilingual level).\n"
            "• Proficiency in Python, TypeScript, Go, Kotlin, Swift, or React.\n"
        ),
    }
    res_en = parse_job_heuristically(en_payload)
    assert res_en.language == "en"
    assert res_en.work_model == "remote"
    assert "Flutter" in res_en.tech_stack
    assert "Swift" in res_en.tech_stack
    assert "Python" in res_en.tech_stack
    assert "Fluency in English (native or bilingual level)." in res_en.must_have
    assert "Work on your own schedule." in res_en.benefits

    pl_payload = {
        "source_portal": "linkedin",
        "title": "Praktyki",
        "company": "Erste Bank Polska",
        "work_model": "hybrid",
        "experience_level_raw": "Początkujący",
        "description_text": (
            "### To masz na bank:\n\n"
            "• umowę o praktykę absolwencką,\n"
            "• płatne praktyki,\n\n"
            "### Aplikuj, jeśli:\n\n"
            "• studiujesz lub jesteś absolwentem,\n"
            "• znajomość języka angielskiego na poziomie komunikatywnym.\n\n"
            "### Mile widziane:\n\n"
            "• znajomość narzędzi (np. SQL)\n"
        ),
    }
    res_pl = parse_job_heuristically(pl_payload)
    assert res_pl.language == "pl"
    assert res_pl.experience_level == "Junior"
    assert res_pl.work_model == "hybrid"
    assert "SQL" in res_pl.tech_stack
    assert "studiujesz lub jesteś absolwentem," in res_pl.must_have
    assert "znajomość narzędzi (np. SQL)" in res_pl.nice_to_have
    assert "umowę o praktykę absolwencką," in res_pl.benefits

    # Title-based Intern fallback when raw level is absent
    res_intern = parse_job_heuristically({"title": "Praktyki", "description_text": "Praktyki IT"})
    assert res_intern.experience_level == "Intern"

    # Polish LinkedIn Mid level label
    res_mid = parse_job_heuristically(
        {
            "title": "Backend Engineer",
            "experience_level_raw": "Średni szczebel",
            "description_text": "Python backend",
        }
    )
    assert res_mid.experience_level == "Mid"

    # Strip LinkedIn response-management boilerplate
    cleaned = prepare_description_for_llm(
        "Promowane przez zatrudniającego · Odpowiedzi są zarządzane poza LinkedIn\n"
        "Flutter Developer role description."
    )
    assert "zarządzane poza LinkedIn" not in cleaned
    assert "Flutter Developer role description." in cleaned


@pytest.mark.asyncio
async def test_linkedin_inbox_ingestion_and_split_view_dedup(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify Screen #1 & Screen #2 LinkedIn ingestion and deduplication across view modes."""
    unique_id_1 = str(4495208000 + (uuid.uuid4().int % 900))
    unique_id_2 = str(4466518000 + (uuid.uuid4().int % 900))
    created_ids: list[str] = []

    try:
        # 1. Screen #1 (Full-screen) payload
        payload_1 = {
            "source_url": (
                f"https://www.linkedin.com/jobs/view/{unique_id_1}/"
                "?alternateChannel=search&eBP=CwEAAAGiRl7k"
            ),
            "source_portal": "linkedin",
            "title": f"Flutter Developer - AI Trainer {unique_id_1}",
            "company": "DataAnnotation",
            "location_raw": "Polska",
            "locations": ["Polska"],
            "work_model": "remote",
            "description_text": "Flutter and Dart software engineering for AI training.",
            "must_have_raw": ["Fluency in English", "Strong software engineering fundamentals"],
            "benefits_raw": ["Work on your own schedule"],
            "contract_type_raw": "Pełny etat",
        }
        res_1 = await async_client.post(
            "/api/v1/inbox",
            headers={"Authorization": f"Bearer {settings.EXTENSION_API_TOKEN}"},
            json=payload_1,
        )
        assert res_1.status_code == 201
        job_id_1 = res_1.json()["id"]
        created_ids.append(job_id_1)

        get_1 = await async_client.get(f"/api/v1/jobs/{job_id_1}")
        assert get_1.status_code == 200
        data_1 = get_1.json()
        assert data_1["source_portal"] == "linkedin"
        assert data_1["source_url"] == f"https://www.linkedin.com/jobs/view/{unique_id_1}"
        assert data_1["work_model"] == "remote"
        assert data_1["locations"] == ["Polska"]

        # 2. Screen #2 (List / split-view) payload
        payload_2 = {
            "source_url": (
                f"https://www.linkedin.com/jobs/collections/recommended/"
                f"?currentJobId={unique_id_2}&discover=recommended"
            ),
            "source_portal": "linkedin",
            "title": f"Praktyki {unique_id_2}",
            "company": "Erste Bank Polska",
            "location_raw": "Lublin, Woj. Lubelskie, Polska",
            "locations": ["Lublin"],
            "work_model": "hybrid",
            "experience_level_raw": "Trainee",
            "description_text": "Praktyki w dziale analizy danych i bankowości.",
            "must_have_raw": ["studiujesz lub jesteś absolwentem"],
            "nice_to_have_raw": ["znajomość narzędzi (np. SQL)"],
            "benefits_raw": ["płatne praktyki"],
        }
        res_2 = await async_client.post(
            "/api/v1/inbox",
            headers={"Authorization": f"Bearer {settings.EXTENSION_API_TOKEN}"},
            json=payload_2,
        )
        assert res_2.status_code == 201
        job_id_2 = res_2.json()["id"]
        created_ids.append(job_id_2)

        get_2 = await async_client.get(f"/api/v1/jobs/{job_id_2}")
        assert get_2.status_code == 200
        data_2 = get_2.json()
        assert data_2["source_portal"] == "linkedin"
        assert data_2["source_url"] == f"https://www.linkedin.com/jobs/view/{unique_id_2}"
        assert data_2["work_model"] == "hybrid"
        assert data_2["locations"] == ["Lublin"]

        # 3. Re-ingesting the same job from full-screen URL updates existing record (dedup)
        payload_2_fullscreen = {
            **payload_2,
            "source_url": f"https://www.linkedin.com/jobs/view/{unique_id_2}/?trk=share",
        }
        res_2_dup = await async_client.post(
            "/api/v1/inbox",
            headers={"Authorization": f"Bearer {settings.EXTENSION_API_TOKEN}"},
            json=payload_2_fullscreen,
        )
        assert res_2_dup.status_code == 201
        assert res_2_dup.json()["id"] == job_id_2
    finally:
        if created_ids:
            async with test_session_factory() as session:
                await session.execute(delete(JobOffer).where(JobOffer.id.in_(created_ids)))
                await session.commit()


def test_job_parsing_schemas_coerce_work_model() -> None:
    """Verify empty/invalid LLM work_model values are coerced to None."""
    full_empty = JobParsingLLMOutput.model_validate({"role_summary": "Summary", "work_model": ""})
    assert full_empty.work_model is None

    full_case = JobParsingLLMOutput.model_validate(
        {"role_summary": "Summary", "work_model": " Remote "}
    )
    assert full_case.work_model == "remote"

    micro_none = JobParsingMicroLLMOutput.model_validate(
        {"role_summary": "Summary", "work_model": "none"}
    )
    assert micro_none.work_model is None

    micro_invalid = JobParsingMicroLLMOutput.model_validate(
        {"role_summary": "Summary", "work_model": "not specified"}
    )
    assert micro_invalid.work_model is None


@pytest.mark.asyncio
async def test_llm_client_floors_max_tokens_for_gemini_reasoning_models() -> None:
    """Verify Gemini 2.5+/3+/4 models receive >= 4096 max_tokens even when 400 is passed."""
    client = LLMClient()
    client.gemini_api_key = "test-valid-gemini-key-123456"

    for model_name in ("gemini-4-hydrogen", "gemini-3.8-flash", "gemini-2.5-pro"):
        with (
            patch.object(
                client,
                "_resolve_runtime_config",
                new_callable=AsyncMock,
                return_value={
                    "auto_parse_mode": "auto_api_only",
                    "ollama_base_url": "",
                    "ollama_model": "",
                    "api_provider": "gemini",
                    "api_model": model_name,
                    "routing_mode": "cloud",
                    "local_context_window": 32768,
                    "local_enable_thinking": False,
                    "local_reasoning_effort": "medium",
                    "local_thinking_budget": None,
                    "cloud_context_window": 16384,
                    "cloud_enable_thinking": False,
                    "cloud_reasoning_effort": "medium",
                    "cloud_thinking_budget": None,
                },
            ),
            patch.object(
                client,
                "_call_litellm_json",
                new_callable=AsyncMock,
                return_value={"role_summary": "ok"},
            ) as mock_litellm,
        ):
            await client.generate_json(
                system_prompt="sys",
                user_prompt="usr",
                max_tokens=400,
                task="job_parsing",
            )
            assert mock_litellm.called
            assert mock_litellm.call_args.kwargs["max_tokens"] >= 4096
