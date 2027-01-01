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
        assert secs_a["skills"]["items"] == [{"category": "Core", "skills": ["Python"]}]
        assert secs_a["interests"]["items"] == ["Bieganie"]
        assert "content" not in secs_a["interests"]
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
async def test_refine_block_prevents_custom_fallback_wipe_and_uses_strict_schema(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify refine_block never wipes title/data via CustomSectionBlock fallback or empty LLM."""
    captured_schemas: list[dict[str, Any]] = []

    def _assert_strict_schema(node: Any) -> None:
        if isinstance(node, dict):
            assert "$defs" not in node
            assert "$ref" not in node
            assert "const" not in node
            assert "default" not in node
            if node.get("type") == "object" and isinstance(node.get("properties"), dict):
                assert set(node.get("required", [])) == set(node["properties"].keys())
            for val in node.values():
                _assert_strict_schema(val)
        elif isinstance(node, list):
            for item in node:
                _assert_strict_schema(item)

    initial_sections = [
        {
            "id": "experience",
            "type": "experience",
            "title": "Doświadczenie zawodowe",
            "items": [
                {
                    "position": "Python Developer",
                    "company": "Acme Corp",
                    "location": "Warszawa",
                    "start_date": "2022-01",
                    "end_date": "present",
                    "highlights": ["Built FastAPI services"],
                }
            ],
        },
        {
            "id": "summary",
            "type": "summary",
            "title": "Podsumowanie zawodowe",
            "content": "Doświadczony inżynier backendowy.",
        },
    ]

    async def mock_gen_initial(**kwargs: Any) -> Any:
        return {"job_title": "Python Developer", "sections": initial_sections}

    monkeypatch.setattr(llm_client, "generate_json", mock_gen_initial)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Refine Anti-Wipe Preset",
            "language": "pl",
            "layout_schema": initial_sections,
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

        bad_responses: list[Any] = [
            # 1. Malformed items (list[str]) without title previously matched CustomSectionBlock
            {"id": "experience", "type": "experience", "items": ["Built FastAPI services"]},
            # 2. Empty title and empty items
            {"id": "experience", "type": "experience", "title": "", "items": []},
            # 3. Echoed JSON schema object
            {
                "type": "object",
                "title": "ExperienceSectionBlock",
                "properties": {"id": {"type": "string"}},
            },
            # 4. Mutated id and type
            {"id": "wrong_id", "type": "custom", "title": "", "content": "", "items": []},
        ]

        for bad_payload in bad_responses:

            async def mock_bad(payload: Any = bad_payload, **kwargs: Any) -> Any:
                captured_schemas.append(kwargs["response_schema"])
                return payload

            monkeypatch.setattr(llm_client, "generate_json", mock_bad)
            res = await async_client.post(
                f"/api/v1/cv/{cv_id}/refine-block",
                json={"block_id": "experience", "instruction": "Ulepsz opisy"},
            )
            assert res.status_code == 200
            block = res.json()["refined_block"]
            assert block["id"] == "experience"
            assert block["type"] == "experience"
            assert block["title"] == "Doświadczenie zawodowe"
            assert len(block["items"]) == 1
            assert block["items"][0]["company"] == "Acme Corp"

        # 5. Summary with empty title and empty content must preserve original
        async def mock_empty_summary(**kwargs: Any) -> Any:
            captured_schemas.append(kwargs["response_schema"])
            return {"id": "summary", "type": "summary", "title": "", "content": "   "}

        monkeypatch.setattr(llm_client, "generate_json", mock_empty_summary)
        sum_res = await async_client.post(
            f"/api/v1/cv/{cv_id}/refine-block",
            json={"block_id": "summary", "instruction": "Skróć"},
        )
        assert sum_res.status_code == 200
        sum_block = sum_res.json()["refined_block"]
        assert sum_block["id"] == "summary"
        assert sum_block["type"] == "summary"
        assert sum_block["title"] == "Podsumowanie zawodowe"
        assert sum_block["content"] == "Doświadczony inżynier backendowy."

        # Verify all schemas sent to LLM were strictly inlined without $defs/$ref/const/default
        assert len(captured_schemas) == 5
        for schema in captured_schemas:
            _assert_strict_schema(schema)

        # 6. Valid refinement with omitted title preserves original title and saves unsaved edit
        async def mock_valid_no_title(**kwargs: Any) -> Any:
            assert "Nowy opis roboczy" in kwargs["user_prompt"]
            return {
                "id": "summary",
                "type": "summary",
                "title": "",
                "content": "Zwięzłe podsumowanie backend Python.",
            }

        monkeypatch.setattr(llm_client, "generate_json", mock_valid_no_title)
        ok_res = await async_client.post(
            f"/api/v1/cv/{cv_id}/refine-block",
            json={
                "block_id": "summary",
                "instruction": "Skróć",
                "current_block": {
                    "id": "summary",
                    "type": "summary",
                    "title": "Podsumowanie zawodowe",
                    "content": "Nowy opis roboczy",
                },
            },
        )
        assert ok_res.status_code == 200
        ok_block = ok_res.json()["refined_block"]
        assert ok_block["title"] == "Podsumowanie zawodowe"
        assert ok_block["content"] == "Zwięzłe podsumowanie backend Python."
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


def _make_six_sample_projects() -> list[dict[str, Any]]:
    """Build 6 sample projects with varying relevance to sample_job_offer."""
    long_essay = (
        "Architektura systemu została zaprojektowana jako zestaw niezależnych mikroserwisów "
        "komunikujących się asynchronicznie przez kolejkę zdarzeń oraz API REST w FastAPI. "
        "W warstwie danych wykorzystano PostgreSQL z partycjonowaniem tabel oraz migracjami "
        "Alembic, natomiast środowisko skonteneryzowano w Docker i wdrożono na Kubernetes.\n\n"
        "Dodatkowo zaimplementowano rozbudowany moduł audytu, metryk Prometheus, panel admina, "
        "mechanizmy cache Redis, testy obciążeniowe Locust oraz automatyczne raportowanie błędów. "
        "Całość została udokumentowana w Confluence wraz z podręcznikiem wdrożeniowym dla zespołu "
        "utrzymaniowego oraz szczegółową analizą kosztów infrastruktury w chmurze."
    )
    return [
        {
            "name": "StaticLanding",
            "role": "Frontend Developer",
            "description": "Prosta strona wizytówkowa z formularzem kontaktowym.",
            "technologies": ["HTML", "CSS", "jQuery"],
        },
        {
            "name": "LegacyDesktopTool",
            "role": "Developer",
            "description": "Aplikacja okienkowa do konwersji plików CSV na XML.",
            "technologies": ["C#", "WPF", "SQLite"],
        },
        {
            "name": "CloudFastAPIHub",
            "role": "Backend Architect",
            "description": long_essay,
            "technologies": [
                "YAML",
                "FastAPI",
                "Redis",
                "Python",
                "PostgreSQL",
                "Docker",
                "Kubernetes",
                "Pytest",
            ],
        },
        {
            "name": "GameModEngine",
            "role": "Hobbyist",
            "description": "Modyfikacja silnika gry 2D w języku Lua.",
            "technologies": ["Lua", "OpenGL"],
        },
        {
            "name": "DataPipelineAPI",
            "role": "Python Engineer",
            "description": "Wysokowydajne API w Python i FastAPI przetwarzające dane w PostgreSQL.",
            "technologies": ["Git", "Python", "FastAPI", "PostgreSQL", "Docker"],
        },
        {
            "name": "MicroBilling",
            "role": "Backend Developer",
            "description": "Serwis fakturowy w Python z konteneryzacją Docker.",
            "technologies": ["Python", "Docker", "Celery"],
        },
    ]


@pytest.mark.asyncio
async def test_prompt_deduplication_guidelines_and_project_preranking(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify projects are deduplicated in prompt, guidelines exist, and items are pre-ranked."""
    captured: dict[str, Any] = {}

    async def mock_generate_json(**kwargs: Any) -> Any:
        captured.update(kwargs)
        return {
            "job_title": "Senior Python Engineer",
            "sections": [
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": "CloudFastAPIHub",
                            "description": "Zwięzły opis architektury FastAPI i PostgreSQL.",
                            "technologies": ["Python", "FastAPI", "PostgreSQL"],
                        }
                    ],
                }
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_generate_json)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Prompt Dedup & Prerank Preset",
            "language": "pl",
            "layout_schema": [
                {
                    "id": "experience",
                    "type": "experience",
                    "title": "Doświadczenie",
                    "items": [
                        {
                            "position": "Python Dev",
                            "company": "Acme",
                            "start_date": "2022",
                            "end_date": "present",
                            "highlights": ["Built services"],
                        }
                    ],
                },
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": _make_six_sample_projects(),
                },
            ],
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        # Case A: experience=raw (in read-only context), projects=ai (ONLY in ai_sections)
        gen_res = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "pl",
                "sections": [
                    {"id": "experience", "mode": "raw"},
                    {"id": "projects", "mode": "ai"},
                ],
            },
        )
        assert gen_res.status_code == 201

        sys_prompt = captured["system_prompt"]
        user_prompt = captured["user_prompt"]

        assert "HYBRYDOWA SELEKCJA PROJEKTÓW ('projects'):" in sys_prompt
        assert "Wybierz 1–3 projektów" in sys_prompt
        assert "=== WYTYCZNE DLA SEKCJI PROJEKTÓW ('projects') ===" in user_prompt
        assert "do 3 projektów w modelu hybrydowym" in user_prompt

        readonly_marker = "=== PROFIL KANDYDATA (KONTEKST TYLKO DO ODCZYTU — ŹRÓDŁO FAKTÓW) ===\n"
        ai_marker = "\n=== SEKCJE DO DOSTOSOWANIA I ZWRÓCENIA W JSON ===\n"
        proj_guidelines_marker = "\n=== WYTYCZNE DLA SEKCJI PROJEKTÓW ('projects') ==="
        assert readonly_marker in user_prompt
        _, rest = user_prompt.split(readonly_marker, 1)
        assert proj_guidelines_marker.strip() in rest

        readonly_json = rest.split(proj_guidelines_marker, 1)[0].strip()
        parsed_readonly = json.loads(readonly_json)
        assert [s["id"] for s in parsed_readonly] == ["experience"]
        assert "CloudFastAPIHub" not in readonly_json

        ai_json = user_prompt.split(ai_marker, 1)[1]
        parsed_ai = json.loads(ai_json)
        assert [s["id"] for s in parsed_ai] == ["projects"]
        ai_proj_names = [p["name"] for p in parsed_ai[0]["items"]]
        # Most relevant projects (CloudFastAPIHub, DataPipelineAPI) must precede unrelated ones
        assert ai_proj_names[0] == "CloudFastAPIHub"
        assert ai_proj_names.index("DataPipelineAPI") < ai_proj_names.index("StaticLanding")
        assert ai_proj_names.index("MicroBilling") < ai_proj_names.index("GameModEngine")

        # Case B: only AI section -> read-only context block omitted completely
        captured.clear()
        gen_res_no_readonly = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "pl",
                "sections": [
                    {"id": "experience", "mode": "off"},
                    {"id": "projects", "mode": "ai"},
                ],
            },
        )
        assert gen_res_no_readonly.status_code == 201
        assert readonly_marker.strip() not in captured["user_prompt"]
        assert "Wybierz 1–4 projektów" in captured["system_prompt"]
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_project_cap_enforcement_with_without_experience_and_custom_count(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify max_projects cap (3 with experience, 4 without, or explicit custom count)."""
    six_projects = _make_six_sample_projects()

    async def mock_greedy_llm(**kwargs: Any) -> Any:
        # Greedily return all 6 projects with unrelated ones placed first to test relevance+cap
        return {
            "job_title": "Senior Python Engineer",
            "sections": [
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": p["name"],
                            "description": "Krótki opis projektu.",
                            "technologies": p["technologies"],
                        }
                        for p in six_projects
                    ],
                }
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_greedy_llm)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Project Cap Preset",
            "language": "pl",
            "layout_schema": [
                {
                    "id": "experience",
                    "type": "experience",
                    "title": "Doświadczenie",
                    "items": [
                        {
                            "position": "Python Dev",
                            "company": "Acme",
                            "start_date": "2022",
                            "end_date": "present",
                            "highlights": ["Built APIs"],
                        }
                    ],
                },
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": six_projects,
                },
            ],
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        # 1. With active experience -> trimmed to 3 most relevant
        res_with_exp = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "pl",
            },
        )
        assert res_with_exp.status_code == 201
        secs_exp = {s["id"]: s for s in res_with_exp.json()["layout_schema"]["sections"]}
        kept_exp = [p["name"] for p in secs_exp["projects"]["items"]]
        assert len(kept_exp) == 3
        assert set(kept_exp) == {"CloudFastAPIHub", "DataPipelineAPI", "MicroBilling"}

        # 2. Without experience -> trimmed to 4 most relevant
        res_no_exp = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "pl",
                "sections": [
                    {"id": "experience", "mode": "off"},
                    {"id": "projects", "mode": "ai"},
                ],
            },
        )
        assert res_no_exp.status_code == 201
        secs_no_exp = {s["id"]: s for s in res_no_exp.json()["layout_schema"]["sections"]}
        kept_no_exp = [p["name"] for p in secs_no_exp["projects"]["items"]]
        assert len(kept_no_exp) == 4
        assert {"CloudFastAPIHub", "DataPipelineAPI", "MicroBilling"}.issubset(set(kept_no_exp))

        # 3. Explicit count in custom_instructions -> trimmed to 2
        res_custom = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "language": "pl",
                "custom_instructions": "Wybierz 2 projekty najlepiej pasujące do oferty.",
            },
        )
        assert res_custom.status_code == 201
        secs_custom = {s["id"]: s for s in res_custom.json()["layout_schema"]["sections"]}
        kept_custom = [p["name"] for p in secs_custom["projects"]["items"]]
        assert len(kept_custom) == 2
        assert set(kept_custom) == {"CloudFastAPIHub", "DataPipelineAPI"}
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_anti_essay_description_condensation_and_concise_preservation(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify AI project descriptions are not hard-truncated while fallbacks condense cleanly."""
    from app.services.cv_generator import FALLBACK_PROJECT_DESC_MAX_CHARS

    ai_rich_desc = (
        "Zbudowałem i opublikowałem w Google Play aplikację mobilno-chmurową (ponad 700 "
        "użytkowników), ułatwiającą studentom i wykładowcom Politechniki Lubelskiej dostęp "
        "do planów zajęć, nawigację po kampusie oraz śledzenie toku studiów. Aplikacja "
        "zastępuje przestarzałe plany z systemu OptiCamp dla wielu wydziałów (m.in. WEiI, "
        "WM, WB). Warstwa backendowa w Pythonie i Firebase Cloud Functions automatycznie "
        "synchronizuje harmonogramy i udostępnia je przez zwalidowane REST API."
    )
    assert len(ai_rich_desc) > 450

    raw_fallback_essay = (
        "Platforma analityczna przetwarzająca strumienie danych w czasie rzeczywistym za pomocą "
        "FastAPI oraz PostgreSQL z partycjonowaniem czasowym (m.in. indeksy BRIN i kolejki Redis) "
        "dla dużej skali. Zespół wdrożył automatyczne testy integracyjne, monitorowanie "
        "Prometheus i Grafana, konteneryzację Docker oraz pełne wdrożenie w klastrze Kubernetes "
        "na produkcji w chmurze. "
        + ("Dodatkowy akapit opisujący szczegóły utrzymania i dokumentacji dla zespołu. " * 7)
    )
    assert len(raw_fallback_essay) > 850

    single_mega_sentence = (
        "Rozbudowany system rozproszony do przetwarzania zdarzeń finansowych w czasie "
        "rzeczywistym wykorzystujący architekturę mikroserwisową w języku Python, framework "
        "FastAPI, bazę danych PostgreSQL z replikacją, kolejkowanie zadań w Redis i Celery, "
        "konteneryzację Docker oraz orkiestrację w klastrze Kubernetes wraz z pełnym "
        "monitoringiem metryk Prometheus, alertami Grafana, automatycznym skalowaniem usług, "
        "audytem bezpieczeństwa i pełnym raportowaniem compliance dla zespołów finansowych "
        "w wielu regionach chmury produkcyjnej (m.in. Europa Zachodnia i Centralna"
    )
    assert len(single_mega_sentence) > FALLBACK_PROJECT_DESC_MAX_CHARS

    concise_desc = "Zwięzłe API w Python i FastAPI z bazą PostgreSQL."

    async def mock_essay_llm(**kwargs: Any) -> Any:
        # Omit PinnedEssayProj so pinning fallback must condense its raw baseline essay,
        # and return empty description for MegaSentenceProj to exercise raw fallback condensation
        return {
            "job_title": "Senior Python Engineer",
            "sections": [
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": "EssayLLMProj",
                            "description": ai_rich_desc,
                            "technologies": ["Python", "FastAPI"],
                        },
                        {
                            "name": "MegaSentenceProj",
                            "description": "",
                            "technologies": ["Python", "Docker"],
                        },
                        {
                            "name": "ConciseProj",
                            "description": concise_desc,
                            "technologies": ["Python"],
                        },
                    ],
                }
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_essay_llm)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Essay Condensation Preset",
            "language": "pl",
            "layout_schema": [
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": "EssayLLMProj",
                            "description": "Base.",
                            "technologies": ["Python", "FastAPI"],
                        },
                        {
                            "name": "MegaSentenceProj",
                            "description": single_mega_sentence,
                            "technologies": ["Python", "Docker"],
                        },
                        {
                            "name": "ConciseProj",
                            "description": "Base.",
                            "technologies": ["Python"],
                        },
                        {
                            "name": "PinnedEssayProj",
                            "description": raw_fallback_essay,
                            "technologies": ["Python", "PostgreSQL"],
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
                "custom_instructions": "Uwzględnij PinnedEssayProj.",
            },
        )
        assert gen_res.status_code == 201
        items = {p["name"]: p for p in gen_res.json()["layout_schema"]["sections"][0]["items"]}

        # AI-generated descriptions are preserved in full (no hard 380-char cutoff)
        assert items["EssayLLMProj"]["description"] == ai_rich_desc
        assert items["ConciseProj"]["description"] == concise_desc

        # Raw baseline fallbacks condense cleanly without breaking on abbreviations or parens
        pinned_desc = items["PinnedEssayProj"]["description"]
        assert len(pinned_desc) <= FALLBACK_PROJECT_DESC_MAX_CHARS
        assert pinned_desc.endswith(".")
        assert "(m.in. indeksy BRIN i kolejki Redis)" in pinned_desc

        mega_out = items["MegaSentenceProj"]["description"]
        assert len(mega_out) <= FALLBACK_PROJECT_DESC_MAX_CHARS
        assert mega_out.endswith("…")
        assert mega_out.count("(") == mega_out.count(")")
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_project_technology_grounding_prioritization_and_cap(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify hallucinated project tech is stripped, job matches come first, and list caps at 6."""
    from app.services.cv_generator import PROJECT_MAX_TECHNOLOGIES

    async def mock_tech_llm(**kwargs: Any) -> Any:
        return {
            "job_title": "Senior Python Engineer",
            "sections": [
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": "StackProj",
                            "description": "API z wykorzystaniem Alembic oraz Python i FastAPI.",
                            "technologies": [
                                "Rust",  # Hallucinated: not in baseline tech or baseline name/desc
                                "YAML",
                                "Redis",
                                "Kubernetes",
                                "PostgreSQL",
                                "Docker",
                                "FastAPI",
                                "Python",
                                "Alembic",  # Evidence in baseline description -> allowed
                            ],
                        }
                    ],
                }
            ],
        }

    monkeypatch.setattr(llm_client, "generate_json", mock_tech_llm)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Tech Grounding Preset",
            "language": "pl",
            "layout_schema": [
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": "StackProj",
                            "description": "Platforma backendowa wspierana przez migracje Alembic.",
                            "technologies": [
                                "YAML",
                                "Redis",
                                "Python",
                                "FastAPI",
                                "PostgreSQL",
                                "Docker",
                                "Kubernetes",
                            ],
                        }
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
        techs = gen_res.json()["layout_schema"]["sections"][0]["items"][0]["technologies"]

        assert "Rust" not in techs
        assert len(techs) <= PROJECT_MAX_TECHNOLOGIES
        assert len(techs) == 6
        # High-priority job keywords appear before nice_to_have (Kubernetes) and unrelated
        assert set(techs[:4]) == {"PostgreSQL", "Docker", "FastAPI", "Python"}
        assert techs[4] == "Kubernetes"
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_deterministic_fallback_selects_top_projects_and_condenses_essays(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
):
    """Verify deterministic fallback ranks & caps projects and condenses long baseline essays."""
    from app.services.cv_generator import PROJECT_DESC_HARD_MAX_CHARS, PROJECT_MAX_TECHNOLOGIES

    async def mock_failing_llm(**kwargs: Any) -> Any:
        raise RuntimeError("Simulated LLM outage")

    monkeypatch.setattr(llm_client, "generate_json", mock_failing_llm)

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Fallback Projects Preset",
            "language": "pl",
            "layout_schema": [
                {
                    "id": "experience",
                    "type": "experience",
                    "title": "Doświadczenie",
                    "items": [
                        {
                            "position": "Python Dev",
                            "company": "Acme",
                            "start_date": "2022",
                            "end_date": "present",
                            "highlights": ["API development"],
                        }
                    ],
                },
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": _make_six_sample_projects(),
                },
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
        cv = gen_res.json()
        assert "[Tryb awaryjny — bez AI]" in cv["change_summary"]

        secs = {s["id"]: s for s in cv["layout_schema"]["sections"]}
        proj_items = secs["projects"]["items"]
        assert len(proj_items) == 3
        assert [p["name"] for p in proj_items][:2] == ["CloudFastAPIHub", "DataPipelineAPI"]
        assert proj_items[2]["name"] == "MicroBilling"

        # Long essay in CloudFastAPIHub must be condensed and its techs prioritized & capped
        hub = proj_items[0]
        assert len(hub["description"]) <= PROJECT_DESC_HARD_MAX_CHARS
        assert "\n" not in hub["description"]
        assert len(hub["technologies"]) <= PROJECT_MAX_TECHNOLOGIES
        assert set(hub["technologies"][:4]) == {"FastAPI", "Python", "PostgreSQL", "Docker"}
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_cv_and_preset_language_validation(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify strict pl/en language validation and case normalization across CV & preset APIs."""
    # Invalid language in /cv/generate -> 422
    for invalid_lang in ("de", "fr", "", "english"):
        gen_err = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "language": invalid_lang,
            },
        )
        assert gen_err.status_code == 422

    # Invalid language in /cv/preview -> 422
    preview_err = await async_client.post(
        "/api/v1/cv/preview",
        json={
            "sections": [],
            "language": "de",
        },
    )
    assert preview_err.status_code == 422

    # Invalid language in layout_schema -> 422
    layout_err = await async_client.post(
        "/api/v1/cv/preview",
        json={
            "sections": [],
            "language": "pl",
            "layout_schema": {
                "language": "es",
                "sections": [],
            },
        },
    )
    assert layout_err.status_code == 422

    # Invalid language in /presets -> 422
    preset_err = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Invalid Lang Preset",
            "language": "de",
            "layout_schema": {"language": "pl", "sections": []},
        },
    )
    assert preset_err.status_code == 422

    # Uppercase/padded valid language (' EN ') normalizes cleanly to 'en'
    preset_ok = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Normalized EN Preset",
            "language": " EN ",
            "layout_schema": {
                "language": "EN",
                "sections": [
                    {"id": "summary", "type": "summary", "title": "Summary", "content": "Test"}
                ],
            },
        },
    )
    assert preset_ok.status_code == 201
    preset_data = preset_ok.json()
    assert preset_data["language"] == "en"
    assert preset_data["layout_schema"]["language"] == "en"
    preset_id = preset_data["id"]

    try:
        put_err = await async_client.put(
            f"/api/v1/presets/{preset_id}",
            json={"language": "de"},
        )
        assert put_err.status_code == 422

        async def mock_llm(**kwargs: Any) -> Any:
            return {
                "job_title": "Python Engineer",
                "sections": [
                    {
                        "id": "summary",
                        "type": "summary",
                        "title": "Professional Summary",
                        "content": "Experienced Python developer focused on backend APIs.",
                    }
                ],
            }

        monkeypatch.setattr(llm_client, "generate_json", mock_llm)

        gen_ok = await async_client.post(
            "/api/v1/cv/generate",
            json={
                "job_offer_id": str(sample_job_offer.id),
                "preset_id": preset_id,
                "sections": [{"id": "summary", "mode": "ai"}],
                "language": " EN ",
            },
        )
        assert gen_ok.status_code == 201
        gen_data = gen_ok.json()
        assert gen_data["language"] == "en"
        assert gen_data["layout_schema"]["language"] == "en"
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")
