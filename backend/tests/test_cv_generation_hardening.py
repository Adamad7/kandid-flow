"""Tests for CV generation hardening, custom instructions, and editable system prompts."""

import json
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import delete

from app.models.job import JobOffer
from app.services.cv_prompts import DEFAULT_CV_GENERATION_SYSTEM_PROMPT
from app.services.llm_client import llm_client
from tests import conftest as test_conftest


@pytest.mark.asyncio
async def test_settings_cv_generation_system_prompt_lifecycle(async_client: httpx.AsyncClient):
    """Verify GET/PATCH system_prompt lifecycle, normalization, and default prompt exposure."""
    get_res = await async_client.get("/api/v1/settings")
    assert get_res.status_code == 200
    original_settings = get_res.json()
    assert (
        original_settings["default_cv_generation_system_prompt"]
        == DEFAULT_CV_GENERATION_SYSTEM_PROMPT
    )

    original_tasks = original_settings["tasks_config"]
    try:
        # 1. Save custom system prompt
        custom_prompt = "Pisz konkretnie i z naciskiem na architekturę chmurową."
        tasks_payload = json.loads(json.dumps(original_tasks))
        tasks_payload["cv_generation"]["system_prompt"] = f"  {custom_prompt}  "

        patch_res = await async_client.patch(
            "/api/v1/settings",
            json={"tasks_config": tasks_payload},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["tasks_config"]["cv_generation"]["system_prompt"] == custom_prompt

        # 2. Empty / whitespace string normalizes to None
        tasks_payload["cv_generation"]["system_prompt"] = "   \n  "
        patch_empty = await async_client.patch(
            "/api/v1/settings",
            json={"tasks_config": tasks_payload},
        )
        assert patch_empty.status_code == 200
        assert patch_empty.json()["tasks_config"]["cv_generation"]["system_prompt"] is None

        # 3. Prompt identical to built-in default normalizes to None
        tasks_payload["cv_generation"]["system_prompt"] = (
            f"  {DEFAULT_CV_GENERATION_SYSTEM_PROMPT} "
        )
        patch_default = await async_client.patch(
            "/api/v1/settings",
            json={"tasks_config": tasks_payload},
        )
        assert patch_default.status_code == 200
        assert patch_default.json()["tasks_config"]["cv_generation"]["system_prompt"] is None
    finally:
        await async_client.patch("/api/v1/settings", json={"tasks_config": original_tasks})


@pytest.mark.asyncio
async def test_custom_system_prompt_used_with_technical_contract(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify custom system_prompt from DB is passed to LLM with non-editable contract."""
    get_res = await async_client.get("/api/v1/settings")
    original_tasks = get_res.json()["tasks_config"]
    custom_prompt = "Mój niestandardowy prompt redakcyjny dla IT."

    captured: dict[str, Any] = {}

    async def mock_generate_json(**kwargs: Any) -> Any:
        captured.update(kwargs)
        return {
            "job_title": "Senior Python Engineer",
            "sections": [
                {
                    "id": "summary",
                    "type": "summary",
                    "title": "O mnie",
                    "content": "Doświadczony inżynier Python i FastAPI.",
                }
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_generate_json)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Prompt Test Preset",
            "language": "pl",
            "layout_schema": [
                {"id": "summary", "type": "summary", "title": "O mnie", "content": "Base summary"}
            ],
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        tasks_payload = json.loads(json.dumps(original_tasks))
        tasks_payload["cv_generation"]["system_prompt"] = custom_prompt
        await async_client.patch("/api/v1/settings", json={"tasks_config": tasks_payload})

        gen_res = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "pl",
                "llm_provider": "gemini",
            },
        )
        assert gen_res.status_code == 201

        assert captured["task"] == "cv_generation"
        assert captured["response_schema"] is not None
        assert captured["system_prompt"].startswith(custom_prompt)
        assert "=== KONTRAKT TECHNICZNY WYJŚCIA (NIEMODYFIKOWALNY) ===" in captured["system_prompt"]
        assert "CVTailoredLLMOutput" in captured["system_prompt"]
    finally:
        await async_client.patch("/api/v1/settings", json={"tasks_config": original_tasks})
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_custom_instructions_prompt_summary_and_project_pinning(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify custom_instructions appears in prompt, change_summary, and pins mentioned project."""
    captured: dict[str, Any] = {}

    async def mock_generate_json(**kwargs: Any) -> Any:
        captured.update(kwargs)
        # LLM intentionally omits "KandidFlow" and returns only "OtherApp"
        return {
            "job_title": "Senior Python Engineer",
            "sections": [
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": "OtherApp",
                            "role": "Developer",
                            "description": "Tailored OtherApp description.",
                            "technologies": ["Python"],
                        }
                    ],
                }
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_generate_json)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Project Pinning Preset",
            "language": "pl",
            "layout_schema": [
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": "OtherApp",
                            "role": "Developer",
                            "url": "https://example.com/other",
                            "start_date": "2022",
                            "end_date": "2023",
                            "description": "Other app.",
                            "technologies": ["Python"],
                        },
                        {
                            "name": "KandidFlow",
                            "role": "Lead Architect",
                            "url": "https://github.com/user/kandidflow",
                            "start_date": "2024",
                            "end_date": "present",
                            "description": "ATS automation platform.",
                            "technologies": ["FastAPI", "PostgreSQL"],
                        },
                    ],
                }
            ],
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        instruction = "Uwzględnij projekt KandidFlow oraz podkreśl FastAPI."
        gen_res = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "tailoring_mode": "full",
                "language": "pl",
                "custom_instructions": instruction,
            },
        )
        assert gen_res.status_code == 201
        cv = gen_res.json()

        user_prompt = captured["user_prompt"]
        assert "=== KRÓTKA INSTRUKCJA KANDYDATA DLA TEGO CV (WYSOKI PRIORYTET) ===" in user_prompt
        assert instruction in user_prompt
        assert "Instrukcja:" in cv["change_summary"]
        assert "KandidFlow" in cv["change_summary"]

        proj_items = cv["layout_schema"]["sections"][0]["items"]
        assert proj_items[0]["name"] == "KandidFlow"
        assert any(item["name"] == "OtherApp" for item in proj_items)
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_only_ai_sections_requested_and_json_prompt_format(
    async_client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify raw/pagebreak excluded from AI output list, preserved verbatim, and JSON used."""
    captured: dict[str, Any] = {}

    async def mock_generate_json(**kwargs: Any) -> Any:
        captured.update(kwargs)
        return {
            "job_title": "Backend Engineer",
            "sections": [
                {
                    "id": "summary",
                    "type": "summary",
                    "title": "O mnie",
                    "content": "Dopasowane podsumowanie backendowe.",
                },
                # Attempt to tamper with raw experience — must be ignored
                {
                    "id": "experience",
                    "type": "experience",
                    "title": "Doświadczenie",
                    "items": [{"position": "Fake", "company": "FakeCo", "highlights": ["Fake"]}],
                },
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_generate_json)

    # Create unparsed job offer (structured_data=None) to test raw_payload fallback signal too
    raw_job = JobOffer(
        source_url=f"https://pracuj.pl/praca/pytest-unparsed-{uuid.uuid4()}",
        source_portal="pracuj",
        company_name="SignalCorp",
        role_title="Backend Engineer",
        status="inbox",
        raw_payload={
            "description_text": "Szukamy Backend Engineera.\n\nKlauzula RODO: Zgoda na dane.",
            "must_have_raw": ["Python", "PostgreSQL"],
            "tech_stack_raw": ["FastAPI"],
        },
        structured_data=None,
    )
    async with test_conftest.test_session_factory() as session:
        session.add(raw_job)
        await session.commit()
        await session.refresh(raw_job)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Mixed Modes Preset",
            "language": "pl",
            "layout_schema": {
                "sections": [
                    {"id": "summary", "type": "summary", "title": "O mnie", "content": "Base"},
                    {
                        "id": "experience",
                        "type": "experience",
                        "title": "Doświadczenie",
                        "items": [
                            {
                                "position": "Python Dev",
                                "company": "RealCo",
                                "start_date": "2022",
                                "end_date": "present",
                                "highlights": ["Built APIs"],
                            }
                        ],
                    },
                    {"id": "pagebreak", "type": "pagebreak", "title": "Separator stron"},
                ]
            },
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        gen_res = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(raw_job.id),
                "preset_id": preset_id,
                "language": "pl",
                "sections": [
                    {"id": "summary", "mode": "ai"},
                    {"id": "experience", "mode": "raw"},
                ],
            },
        )
        assert gen_res.status_code == 201
        cv = gen_res.json()

        sections = cv["layout_schema"]["sections"]
        assert [s["id"] for s in sections] == ["summary", "experience", "pagebreak"]
        assert sections[1]["items"][0]["company"] == "RealCo"
        assert sections[2]["type"] == "pagebreak"

        user_prompt = captured["user_prompt"]
        sys_prompt = captured["system_prompt"]
        assert "[summary]" in sys_prompt

        # Verify valid JSON (not Python repr) in prompt sections
        ai_marker = "=== SEKCJE DO DOSTOSOWANIA I ZWRÓCENIA W JSON ===\n"
        ai_json_text = user_prompt.split(ai_marker, 1)[1]
        parsed_ai_sections = json.loads(ai_json_text)
        assert [s["id"] for s in parsed_ai_sections] == ["summary"]

        assert "must_have_raw" in user_prompt
        assert "Klauzula RODO: Zgoda na dane" not in user_prompt
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")
        async with test_conftest.test_session_factory() as session:
            await session.execute(delete(JobOffer).where(JobOffer.id == raw_job.id))
            await session.commit()


@pytest.mark.asyncio
async def test_deterministic_fallback_no_hallucinations_reorders_skills_and_en(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify fallback avoids injecting skills, reorders matching skills, respects EN & off."""

    async def mock_failing_llm(**kwargs: Any) -> Any:
        raise RuntimeError("Simulated LLM outage")

    monkeypatch.setattr(llm_client, "generate_json", mock_failing_llm)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Fallback Test Preset",
            "language": "pl",
            "layout_schema": [
                {"id": "summary", "type": "summary", "title": "O mnie", "content": "Engineer."},
                {
                    "id": "skills",
                    "type": "skills",
                    "title": "Umiejętności",
                    "items": [
                        {
                            "category": "Backend",
                            "skills": ["Django", "SQLite", "FastAPI", "Python"],
                        }
                    ],
                },
                {"id": "clause", "type": "clause", "title": "Klauzula RODO", "content": "RODO"},
            ],
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        # 1. Clause off + EN language
        gen_res = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "en",
                "sections": [
                    {"id": "summary", "mode": "ai"},
                    {"id": "skills", "mode": "ai"},
                    {"id": "clause", "mode": "off"},
                ],
            },
        )
        assert gen_res.status_code == 201
        cv = gen_res.json()
        assert "[Tryb awaryjny — bez AI]" in cv["change_summary"]

        secs = {s["id"]: s for s in cv["layout_schema"]["sections"]}
        assert "clause" not in secs
        assert secs["summary"]["title"] == "Professional Summary"
        assert "Motivated to contribute" in secs["summary"]["content"]

        # sample_job_offer has Python, FastAPI, PostgreSQL, Docker, Kubernetes
        # Fallback must NOT inject PostgreSQL/Docker/Kubernetes, only reorder FastAPI & Python first
        skills_list = secs["skills"]["items"][0]["skills"]
        assert set(skills_list) == {"Django", "SQLite", "FastAPI", "Python"}
        assert skills_list[:2] == ["FastAPI", "Python"]

        # 2. Clause ai + EN language -> English GDPR clause
        gen_res_2 = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "en",
                "sections": [
                    {"id": "summary", "mode": "ai"},
                    {"id": "clause", "mode": "ai"},
                ],
            },
        )
        assert gen_res_2.status_code == 201
        secs_2 = {s["id"]: s for s in gen_res_2.json()["layout_schema"]["sections"]}
        assert secs_2["clause"]["title"] == "GDPR Clause"
        assert "GDPR" in secs_2["clause"]["content"]
        assert "Pytest Corp" in secs_2["clause"]["content"]
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_preset_styling_preserved_and_all_sections_off_returns_400(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify preset styling preservation and HTTP 400 when all sections are 'off'."""

    async def mock_generate_json(**kwargs: Any) -> Any:
        return {
            "job_title": "Python Engineer",
            "sections": [
                {"id": "summary", "type": "summary", "title": "O mnie", "content": "Tailored."}
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_generate_json)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Styled Preset",
            "language": "pl",
            "layout_schema": {
                "styling": {
                    "accent_color": "#0f766e",
                    "margin_x_cm": 1.4,
                    "margin_y_cm": 1.5,
                },
                "sections": [
                    {"id": "summary", "type": "summary", "title": "O mnie", "content": "Base."}
                ],
            },
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        gen_res = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "pl",
            },
        )
        assert gen_res.status_code == 201
        styling = gen_res.json()["layout_schema"]["styling"]
        assert styling["accent_color"] == "#0f766e"
        assert styling["margin_x_cm"] == 1.4

        # All sections off -> 400
        bad_res = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "pl",
                "sections": [{"id": "summary", "mode": "off"}],
            },
        )
        assert bad_res.status_code == 400
        assert "Wybierz co najmniej jedną niepustą sekcję CV" in bad_res.json()["detail"]
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_malformed_llm_output_sanitized_without_500(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify malformed LLM responses are safely sanitized and validated without 500."""
    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Sanitization Preset",
            "language": "pl",
            "layout_schema": [
                {"id": "summary", "type": "summary", "title": "O mnie", "content": "Base summary"},
                {
                    "id": "skills",
                    "type": "skills",
                    "title": "Umiejętności",
                    "items": [{"category": "Core", "skills": ["Python"]}],
                },
                {
                    "id": "interests",
                    "type": "interests",
                    "title": "Zainteresowania",
                    "items": ["Szachy"],
                    "content": "",
                },
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": "RealProj",
                            "role": "Dev",
                            "description": "Real description",
                            "technologies": ["Python"],
                        }
                    ],
                },
            ],
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        # Case A: malformed inner block fields
        async def mock_malformed_inner(**kwargs: Any) -> Any:
            return {
                "job_title": "Senior Python Engineer",
                "sections": [
                    {"id": "summary", "type": "summary", "content": ""},
                    {"id": "skills", "type": "skills", "items": ["Python", "FastAPI", "Python"]},
                    {
                        "id": "interests",
                        "type": "interests",
                        "items": ["Bieganie"],
                        "content": None,
                    },
                    {
                        "id": "projects",
                        "type": "projects",
                        "items": [{"name": "HallucinatedProj", "description": "Fake"}],
                    },
                ],
            }

        monkeypatch.setattr(llm_client, "generate_json", mock_malformed_inner)
        res_a = await async_client.post(
            "/api/v1/cv/generate",
            json={"job_offer_id": str(sample_job_offer.id), "preset_id": preset_id},
        )
        assert res_a.status_code == 201
        secs_a = {s["id"]: s for s in res_a.json()["layout_schema"]["sections"]}
        assert secs_a["summary"]["content"] == "Base summary"
        assert secs_a["skills"]["items"] == [{"category": "Core", "skills": ["Python", "FastAPI"]}]
        assert secs_a["interests"]["content"] == ""
        assert secs_a["projects"]["items"][0]["name"] == "RealProj"

        # Case B: non-dict top-level output
        async def mock_non_dict(**kwargs: Any) -> Any:
            return ["unexpected", "list"]

        monkeypatch.setattr(llm_client, "generate_json", mock_non_dict)
        res_b = await async_client.post(
            "/api/v1/cv/generate",
            json={"job_offer_id": str(sample_job_offer.id), "preset_id": preset_id},
        )
        assert res_b.status_code == 201
        assert "[Tryb awaryjny — bez AI]" in res_b.json()["change_summary"]
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_multi_role_experience_grounding_and_target_company_return(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify multi-role same-company grounding without collision & returning to target company."""

    async def mock_generate_json(**kwargs: Any) -> Any:
        return {
            "job_title": "Senior Python Engineer",
            "sections": [
                {
                    "id": "experience",
                    "type": "experience",
                    "title": "Doświadczenie zawodowe",
                    "items": [
                        # Reversed order for Acme Corp roles
                        {
                            "position": "Senior Backend Developer",
                            "company": "Acme Corp",
                            "start_date": "2022-01",
                            "end_date": "2024-05",
                            "highlights": ["Tailored senior highlight"],
                        },
                        {
                            "position": "Junior Backend Developer",
                            "company": "Acme Corp",
                            "start_date": "2020-01",
                            "end_date": "2021-12",
                            "highlights": ["Tailored junior highlight"],
                        },
                        # Returning to Pytest Corp (genuine baseline entry)
                        {
                            "position": "Python Intern",
                            "company": "Pytest Corp",
                            "start_date": "2019-06",
                            "end_date": "2019-09",
                            "highlights": ["Tailored internship highlight"],
                        },
                        # Hallucinated target company override for OtherSoft
                        {
                            "position": "Mid Developer",
                            "company": "Pytest Corp",
                            "start_date": "2024-06",
                            "end_date": "present",
                            "highlights": ["Hallucinated target company highlight"],
                        },
                    ],
                }
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_generate_json)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Multi-Role Experience Preset",
            "language": "pl",
            "layout_schema": [
                {
                    "id": "experience",
                    "type": "experience",
                    "title": "Doświadczenie zawodowe",
                    "items": [
                        {
                            "position": "Junior Backend Developer",
                            "company": "Acme Corp",
                            "start_date": "2020-01",
                            "end_date": "2021-12",
                            "highlights": ["Original junior"],
                        },
                        {
                            "position": "Senior Backend Developer",
                            "company": "Acme Corp",
                            "start_date": "2022-01",
                            "end_date": "2024-05",
                            "highlights": ["Original senior"],
                        },
                        {
                            "position": "Python Intern",
                            "company": "Pytest Corp",
                            "start_date": "2019-06",
                            "end_date": "2019-09",
                            "highlights": ["Original intern"],
                        },
                        {
                            "position": "Mid Developer",
                            "company": "OtherSoft",
                            "start_date": "2024-06",
                            "end_date": "present",
                            "highlights": ["Original OtherSoft"],
                        },
                    ],
                }
            ],
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        gen_res = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "pl",
            },
        )
        assert gen_res.status_code == 201
        items = gen_res.json()["layout_schema"]["sections"][0]["items"]

        assert items[0]["position"] == "Junior Backend Developer"
        assert items[0]["highlights"] == ["Tailored junior highlight"]
        assert items[1]["position"] == "Senior Backend Developer"
        assert items[1]["highlights"] == ["Tailored senior highlight"]
        assert items[2]["company"] == "Pytest Corp"
        assert items[2]["highlights"] == ["Tailored internship highlight"]
        assert items[3]["company"] == "OtherSoft"
        assert items[3]["highlights"] == ["Original OtherSoft"]
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_refine_block_validation_json_prompt_and_db_persistence(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify refine_block passes JSON prompts + response_schema, validates, and persists."""
    captured: dict[str, Any] = {}

    async def mock_gen_initial(**kwargs: Any) -> Any:
        return {
            "job_title": "Senior Python Engineer",
            "sections": [
                {
                    "id": "skills",
                    "type": "skills",
                    "title": "Umiejętności",
                    "items": [{"category": "Backend", "skills": ["Python", "FastAPI"]}],
                }
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_gen_initial)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Refine Persistence Preset",
            "language": "pl",
            "layout_schema": [
                {
                    "id": "skills",
                    "type": "skills",
                    "title": "Umiejętności",
                    "items": [{"category": "Backend", "skills": ["Python", "FastAPI"]}],
                }
            ],
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        gen_res = await async_client.post(
            "/api/v1/cv/generate",
            json={"job_offer_id": str(sample_job_offer.id), "preset_id": preset_id},
        )
        assert gen_res.status_code == 201
        cv_id = gen_res.json()["id"]

        # 1. Valid refinement persisted to DB
        async def mock_refine_valid(**kwargs: Any) -> Any:
            captured.update(kwargs)
            return {
                "id": "skills",
                "type": "skills",
                "title": "Kluczowe umiejętności",
                "items": [{"category": "Backend Python", "skills": ["FastAPI", "Python"]}],
            }

        monkeypatch.setattr(llm_client, "generate_json", mock_refine_valid)
        refine_res = await async_client.post(
            f"/api/v1/cv/{cv_id}/refine-block",
            json={"block_id": "skills", "instruction": "Uporządkuj według FastAPI"},
        )
        assert refine_res.status_code == 200
        assert captured.get("response_schema") is not None
        block_marker = "=== CURRENT CV SECTION BLOCK TO REFINE ===\n"
        block_json_part = (
            captured["user_prompt"]
            .split(block_marker, 1)[1]
            .split("\n\n=== CANDIDATE INSTRUCTION ===", 1)[0]
        )
        assert json.loads(block_json_part)["id"] == "skills"

        # Confirm persisted via fresh GET
        get_cv = await async_client.get(f"/api/v1/cv/{cv_id}")
        assert get_cv.status_code == 200
        persisted_skills = get_cv.json()["layout_schema"]["sections"][0]
        assert persisted_skills["title"] == "Kluczowe umiejętności"
        assert persisted_skills["items"][0]["category"] == "Backend Python"

        # 2. Malformed refinement falls back safely without 500
        async def mock_refine_invalid(**kwargs: Any) -> Any:
            return {
                "id": "skills",
                "type": "skills",
                "items": "invalid-string-instead-of-list",
            }

        monkeypatch.setattr(llm_client, "generate_json", mock_refine_invalid)
        refine_bad = await async_client.post(
            f"/api/v1/cv/{cv_id}/refine-block",
            json={"block_id": "skills", "instruction": "Test fallback"},
        )
        assert refine_bad.status_code == 200
        assert isinstance(refine_bad.json()["refined_block"]["items"], list)
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_enable_thinking_none_uses_settings_timeout_and_targeted_mode_locks_sections(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify omitted enable_thinking defers to DB settings for timeout & targeted locks."""
    get_res = await async_client.get("/api/v1/settings")
    original_tasks = get_res.json()["tasks_config"]
    captured: dict[str, Any] = {}

    async def mock_generate_json(**kwargs: Any) -> Any:
        captured.update(kwargs)
        return {
            "job_title": "Senior Python Engineer",
            "sections": [
                {"id": "summary", "type": "summary", "content": "Targeted summary."},
                {
                    "id": "experience",
                    "type": "experience",
                    "items": [{"position": "Injected", "company": "Fake", "highlights": ["X"]}],
                },
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_generate_json)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Timeout & Targeted Preset",
            "language": "pl",
            "layout_schema": [
                {"id": "summary", "type": "summary", "title": "O mnie", "content": "Base"},
                {
                    "id": "experience",
                    "type": "experience",
                    "title": "Doświadczenie",
                    "items": [
                        {
                            "position": "Backend Dev",
                            "company": "RealCo",
                            "start_date": "2022",
                            "end_date": "present",
                            "highlights": ["Real highlight"],
                        }
                    ],
                },
            ],
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        tasks_payload = json.loads(json.dumps(original_tasks))
        tasks_payload["cv_generation"]["routing_mode"] = "local"
        tasks_payload["cv_generation"]["local_model"]["enable_thinking"] = True
        await async_client.patch("/api/v1/settings", json={"tasks_config": tasks_payload})

        gen_res = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "tailoring_mode": "targeted_summary_keywords",
                "language": "pl",
            },
        )
        assert gen_res.status_code == 201
        assert captured["enable_thinking"] is None
        assert captured["timeout"] == 300.0

        # Targeted mode must keep experience strictly untouched
        exp_sec = gen_res.json()["layout_schema"]["sections"][1]
        assert exp_sec["items"][0]["company"] == "RealCo"
        assert exp_sec["items"][0]["highlights"] == ["Real highlight"]

        # Disable thinking in settings -> timeout drops to 180.0
        tasks_payload["cv_generation"]["local_model"]["enable_thinking"] = False
        await async_client.patch("/api/v1/settings", json={"tasks_config": tasks_payload})
        gen_res_2 = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "tailoring_mode": "targeted_summary_keywords",
                "language": "pl",
            },
        )
        assert gen_res_2.status_code == 201
        assert captured["timeout"] == 180.0
    finally:
        await async_client.patch("/api/v1/settings", json={"tasks_config": original_tasks})
        await async_client.delete(f"/api/v1/presets/{preset_id}")
