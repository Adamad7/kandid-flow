"""Tests for upgraded CV LLM pipeline: dynamic schemas, match report, page budget, grounding,
enhanced block refinement (preview_only, item_index, grounding), and multimodal PDF audit."""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient

from app.models.job import JobOffer
from app.schemas.candidate import ProjectItem
from app.services.cv_generator import (
    _build_dynamic_cv_generation_schema,
    _clean_job_title,
    _condense_project_description,
    _ground_certificates,
    _ground_projects,
    _ground_skills,
    _ground_summary_or_clause,
    _ground_trainings_or_achievements,
    _sanitize_summary_text,
)
from app.services.cv_prompts import (
    build_block_refinement_prompts,
    build_cv_generation_system_prompt,
    build_cv_generation_user_prompt,
    build_visual_audit_prompts,
)


def test_dynamic_cv_generation_schema_has_no_defs_or_refs_and_omits_match_report() -> None:
    """Dynamic CV schema must inline all types, omit $defs/$ref, and exclude match_report."""
    ai_sections = [
        {"id": "summary", "type": "summary", "title": "O mnie", "content": "Dev"},
        {"id": "skills", "type": "skills", "title": "Umiejętności", "items": []},
    ]
    schema = _build_dynamic_cv_generation_schema(ai_sections)

    assert "$defs" not in schema
    assert "$ref" not in str(schema)
    assert "match_report" not in schema["properties"]
    assert "sections" in schema["properties"]
    items_union = schema["properties"]["sections"]["items"]["anyOf"]
    assert len(items_union) == 2


def test_ground_skills_strips_hallucinated_technologies_not_in_profile() -> None:
    """_ground_skills must reject skills absent from candidate baseline profile."""
    base_sec = {
        "id": "skills",
        "type": "skills",
        "title": "Umiejętności",
        "items": [{"category": "Backend", "skills": ["Python", "FastAPI", "PostgreSQL"]}],
    }
    all_sections = [
        base_sec,
        {
            "id": "projects",
            "type": "projects",
            "title": "Projekty",
            "items": [
                {
                    "name": "KandidFlow",
                    "description": "System oparty o Docker i React.",
                    "technologies": ["Docker", "React"],
                }
            ],
        },
    ]
    tailored = {
        "id": "skills",
        "type": "skills",
        "title": "Umiejętności",
        "items": [
            {
                "category": "Backend",
                "skills": ["Python", "FastAPI", "Kubernetes", "Rust", "Docker"],
            }
        ],
    }
    grounded = _ground_skills(base_sec, tailored, "pl", all_baseline_sections=all_sections)
    returned_skills = grounded["items"][0]["skills"]
    assert "Python" in returned_skills
    assert "FastAPI" in returned_skills
    assert "Docker" in returned_skills
    assert "Kubernetes" not in returned_skills
    assert "Rust" not in returned_skills


def test_user_prompt_scales_description_budget_with_context_window() -> None:
    """Large-context models receive full description (up to 12k) vs 2.5k for small local models."""
    long_desc = "Wymaganie techniczne Python FastAPI Docker. " * 200
    small_prompt = build_cv_generation_user_prompt(
        role="Backend Dev",
        company="Acme",
        target_language="pl",
        structured_data={},
        raw_payload={"description_text": long_desc},
        baseline_sections=[],
        ai_sections=[{"id": "summary", "type": "summary", "content": "x"}],
        custom_instructions=None,
        tailoring_mode="full",
        context_window=8192,
    )
    large_prompt = build_cv_generation_user_prompt(
        role="Backend Dev",
        company="Acme",
        target_language="pl",
        structured_data={},
        raw_payload={"description_text": long_desc},
        baseline_sections=[],
        ai_sections=[{"id": "summary", "type": "summary", "content": "x"}],
        custom_instructions=None,
        tailoring_mode="full",
        context_window=128000,
    )
    assert len(large_prompt) > len(small_prompt) + 3000


async def _create_test_preset(async_client: AsyncClient, title: str) -> str:
    res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": title,
            "language": "pl",
            "layout_schema": [
                {
                    "id": "summary",
                    "type": "summary",
                    "title": "O mnie",
                    "content": "Programista Python z doświadczeniem w FastAPI i PostgreSQL.",
                },
                {
                    "id": "skills",
                    "type": "skills",
                    "title": "Umiejętności",
                    "items": [
                        {"category": "Backend", "skills": ["Python", "FastAPI", "PostgreSQL"]}
                    ],
                },
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": "API Gateway",
                            "role": "Author",
                            "description": "Asynchroniczne API w FastAPI z PostgreSQL.",
                            "technologies": ["Python", "FastAPI", "PostgreSQL"],
                        },
                        {
                            "name": "CLI Tool",
                            "role": "Author",
                            "description": "Proste narzędzie konsolowe w Pythonie.",
                            "technologies": ["Python"],
                        },
                    ],
                },
            ],
        },
    )
    assert res.status_code == 201
    return str(res.json()["id"])


@pytest.mark.asyncio
async def test_generate_cv_runs_page_budget_compression_without_match_report(
    async_client: AsyncClient,
    sample_job_offer: JobOffer,
) -> None:
    """CV generation omits match_report and triggers 1-pass compression when over target_pages."""
    preset_id = await _create_test_preset(async_client, "Enhancements Budget Preset")
    try:
        first_llm_response: dict[str, Any] = {
            "job_title": "Python Backend Engineer",
            "sections": [
                {
                    "id": "summary",
                    "type": "summary",
                    "title": "O mnie",
                    "content": "Inżynier backendu Python/FastAPI projektujący wydajne usługi REST.",
                },
                {
                    "id": "skills",
                    "type": "skills",
                    "title": "Umiejętności",
                    "items": [
                        {
                            "category": "Backend",
                            "skills": ["Python", "FastAPI", "Kubernetes"],
                        }
                    ],
                },
            ],
        }

        compressed_llm_response: dict[str, Any] = {
            "job_title": "Python Backend Engineer",
            "sections": [
                {
                    "id": "summary",
                    "type": "summary",
                    "title": "O mnie",
                    "content": "Backend Python/FastAPI.",
                },
                {
                    "id": "skills",
                    "type": "skills",
                    "title": "Umiejętności",
                    "items": [{"category": "Backend", "skills": ["Python", "FastAPI"]}],
                },
            ],
        }

        mock_gen = AsyncMock(side_effect=[first_llm_response, compressed_llm_response])
        with (
            patch("app.services.cv_generator.llm_client.generate_json", mock_gen),
            patch(
                "app.services.cv_generator.typst_compiler.compile_to_svg",
                side_effect=[["<svg>p1</svg>", "<svg>p2</svg>"], ["<svg>p1</svg>"]],
            ),
        ):
            resp = await async_client.post(
                "/api/v1/cv/generate",
                json={
                    "job_offer_id": str(sample_job_offer.id),
                    "preset_id": preset_id,
                    "language": "pl",
                    "target_pages": 1,
                    "sections": [
                        {"id": "summary", "mode": "ai"},
                        {"id": "skills", "mode": "ai"},
                    ],
                },
            )

        assert resp.status_code == 201
        data = resp.json()
        assert mock_gen.await_count == 2
        assert "match_report" not in data
        skills_sec = next(s for s in data["layout_schema"]["sections"] if s["id"] == "skills")
        assert "Kubernetes" not in skills_sec["items"][0]["skills"]
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_refine_block_preview_only_item_index_and_grounding(
    async_client: AsyncClient,
    sample_job_offer: JobOffer,
) -> None:
    """refine-block supports preview_only without DB mutation, item_index isolation, & grounding."""
    preset_id = await _create_test_preset(async_client, "Enhancements Refine Preset")
    try:
        with patch(
            "app.services.cv_generator.llm_client.generate_json",
            AsyncMock(side_effect=RuntimeError("use fallback for seed")),
        ):
            gen_resp = await async_client.post(
                "/api/v1/cv/generate",
                json={
                    "job_offer_id": str(sample_job_offer.id),
                    "preset_id": preset_id,
                    "language": "pl",
                    "sections": [
                        {"id": "summary", "mode": "ai"},
                        {"id": "projects", "mode": "ai"},
                    ],
                },
            )
        assert gen_resp.status_code == 201
        cv_id = gen_resp.json()["id"]
        orig_projects = next(
            s for s in gen_resp.json()["layout_schema"]["sections"] if s["id"] == "projects"
        )
        second_proj_before = orig_projects["items"][1]

        mock_refine = AsyncMock(
            return_value={
                "change_explanation": "Ukonkretniono opis pierwszego projektu pod ofertę FastAPI.",
                "block": {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": [
                        {
                            "name": "API Gateway",
                            "role": "Author",
                            "description": "Zaprojektowałem asynchroniczne API FastAPI z Postgres.",
                            "technologies": ["Python", "FastAPI", "Kubernetes"],
                        },
                        {
                            "name": "CLI Tool",
                            "role": "Author",
                            "description": "LLM próbował zmienić drugi projekt.",
                            "technologies": ["Python"],
                        },
                    ],
                },
            }
        )

        with patch("app.services.cv_generator.llm_client.generate_json", mock_refine):
            ref_resp = await async_client.post(
                f"/api/v1/cv/{cv_id}/refine-block",
                json={
                    "block_id": "projects",
                    "instruction": "Ukonkretnij pierwszy projekt",
                    "preview_only": True,
                    "item_index": 0,
                },
            )

        assert ref_resp.status_code == 200
        body = ref_resp.json()
        assert body["applied"] is False
        assert body["version"] is None
        assert "Ukonkretniono" in (body["change_explanation"] or "")
        assert "Zaprojektowałem" in body["refined_block"]["items"][0]["description"]
        assert "Kubernetes" not in body["refined_block"]["items"][0]["technologies"]
        assert body["refined_block"]["items"][1]["description"] == second_proj_before["description"]

        get_resp = await async_client.get(f"/api/v1/cv/{cv_id}")
        saved_projects = next(
            s for s in get_resp.json()["layout_schema"]["sections"] if s["id"] == "projects"
        )
        assert saved_projects["items"][0]["description"] == orig_projects["items"][0]["description"]
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_audit_cv_visual_multimodal_and_fallback(
    async_client: AsyncClient,
    sample_job_offer: JobOffer,
) -> None:
    """audit-visual sends PDF attachment and falls back to structural audit if PDF fails."""
    preset_id = await _create_test_preset(async_client, "Enhancements Audit Preset")
    try:
        with patch(
            "app.services.cv_generator.llm_client.generate_json",
            AsyncMock(side_effect=RuntimeError("use fallback for seed")),
        ):
            gen_resp = await async_client.post(
                "/api/v1/cv/generate",
                json={
                    "job_offer_id": str(sample_job_offer.id),
                    "preset_id": preset_id,
                    "language": "pl",
                    "sections": [{"id": "summary", "mode": "ai"}],
                },
            )
        assert gen_resp.status_code == 201
        cv_id = gen_resp.json()["id"]

        audit_payload = {
            "overall_verdict": "Czytelny układ jednostronicowy, warto doprecyzować podsumowanie.",
            "visual_score": 86,
            "strengths": ["Przejrzysta hierarchia nagłówków", "Zwięzła forma"],
            "issues": [
                {
                    "severity": "medium",
                    "category": "content",
                    "section_id": "summary",
                    "title": "Zbyt ogólne podsumowanie",
                    "description": "Podsumowanie nie wskazuje głównej specjalizacji.",
                    "suggested_instruction": "Doprecyzuj podsumowanie pod Python i FastAPI.",
                }
            ],
        }

        mock_audit_ok = AsyncMock(return_value=audit_payload)
        with patch("app.services.cv_generator.llm_client.generate_json", mock_audit_ok):
            res1 = await async_client.post(f"/api/v1/cv/{cv_id}/audit-visual", json={})

        assert res1.status_code == 200
        d1 = res1.json()
        assert d1["used_multimodal_pdf"] is True
        assert d1["visual_score"] == 86
        assert d1["page_count"] >= 1
        assert len(d1["issues"]) == 1
        assert mock_audit_ok.await_args.kwargs.get("attachments") is not None

        mock_audit_fb = AsyncMock(
            side_effect=[RuntimeError("Ollama PDF unsupported"), audit_payload]
        )
        with patch("app.services.cv_generator.llm_client.generate_json", mock_audit_fb):
            res2 = await async_client.post(f"/api/v1/cv/{cv_id}/audit-visual", json={})

        assert res2.status_code == 200
        d2 = res2.json()
        assert d2["used_multimodal_pdf"] is False
        assert mock_audit_fb.await_count == 2
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


@pytest.mark.asyncio
async def test_preview_section_only_renders_only_target_section_without_header(
    async_client: AsyncClient,
) -> None:
    """POST /api/v1/cv/preview with section_only=True compiles compact SVG omitting CV header."""
    resp = await async_client.post(
        "/api/v1/cv/preview",
        json={
            "sections": ["summary"],
            "language": "pl",
            "section_only": True,
            "layout_schema": {
                "full_name": "UniqueHeaderNameSentinel",
                "job_title": "UniqueRoleSentinel",
                "language": "pl",
                "sections": [
                    {
                        "id": "summary",
                        "type": "summary",
                        "title": "O mnie",
                        "content": "Zwięzłe podsumowanie techniczne.",
                    }
                ],
            },
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["svg_pages"]) == 1
    svg = data["svg_pages"][0]
    assert "<svg" in svg
    assert "kf-target:header:full_name" not in svg
    assert "kf-target:section-title:" not in svg


def test_summary_prompt_rules_and_dash_sanitization() -> None:
    """Prompts enforce anti-slop/no-em-dash summary rules and sanitizer removes long dashes."""
    sys_pl = build_cv_generation_system_prompt(
        None,
        target_language="pl",
        ai_section_ids=["summary", "certificates", "trainings"],
        tailoring_mode="full",
    )
    assert "ZAKAZ DŁUGICH MYŚLNIKÓW" in sys_pl
    assert "Słabo (summary)" in sys_pl
    assert "Dobrze (summary)" in sys_pl
    assert "PRIORYTETYZACJA ('certificates', 'trainings')" in sys_pl
    assert "MODEL T-SHAPED" in sys_pl
    assert "dwuczęściowym układzie" in sys_pl

    # Even with a custom system prompt, technical contract enforces summary rules
    sys_custom = build_cv_generation_system_prompt(
        "Własny prompt testowy.",
        target_language="en",
        ai_section_ids=["summary"],
        tailoring_mode="full",
    )
    assert "JAKOŚĆ SEKCJI 'summary'" in sys_custom
    assert "Weak (summary)" in sys_custom

    ref_sys, _ = build_block_refinement_prompts(
        target_language="pl",
        job_role="Trainee AI Engineer",
        job_company="AXA",
        job_structured={},
        job_desc="Python FastAPI",
        cand_name="Jan Kowalski",
        cand_sections=[],
        other_cv_sections=[],
        target_block={"id": "summary", "type": "summary", "title": "O mnie", "content": "Test"},
        instruction="Popraw",
    )
    assert "długich myślników" in ref_sys.lower()

    sanitized = _sanitize_summary_text(
        "Buduję narzędzia w Pythonie — z walidacją Pydantic – w 2–3 krokach."
    )
    assert "\u2014" not in sanitized
    assert "\u2013" not in sanitized
    assert "2-3" in sanitized
    assert sanitized == "Buduję narzędzia w Pythonie, z walidacją Pydantic, w 2-3 krokach."

    fb_flag: list[bool] = []
    grounded = _ground_summary_or_clause(
        {"id": "summary", "type": "summary", "title": "O mnie", "content": "Bazowy opis"},
        {"id": "summary", "type": "summary", "title": "O mnie", "content": "   "},
        "summary",
        "AXA",
        "pl",
        fallback_flag=fb_flag,
    )
    assert grounded["content"] == "Bazowy opis"
    assert fb_flag == [True]


def test_project_sales_pitch_prompts_and_abbreviation_safe_condensation() -> None:
    """Project prompts use sales pitch + technical overview (no hard char cap) and safe fallback."""
    sys_pl = build_cv_generation_system_prompt(
        None,
        target_language="pl",
        ai_section_ids=["projects"],
        tailoring_mode="full",
        project_budget=3,
    )
    assert "sales pitch" in sys_pl.lower()
    assert "technical overview" in sys_pl.lower()
    assert "maks. 350 znaków" not in sys_pl
    assert "Dobrze (projekt" in sys_pl

    sys_en = build_cv_generation_system_prompt(
        None,
        target_language="en",
        ai_section_ids=["projects"],
        tailoring_mode="full",
        project_budget=3,
    )
    assert "Strong (project" in sys_en

    ref_sys, _ = build_block_refinement_prompts(
        target_language="pl",
        job_role="Trainee AI Engineer",
        job_company="AXA",
        job_structured={},
        job_desc="Python FastAPI",
        cand_name="Jan Kowalski",
        cand_sections=[],
        other_cv_sections=[],
        target_block={"id": "projects", "type": "projects", "title": "Projekty", "items": []},
        instruction="Rozbuduj opis projektu",
    )
    assert "sales pitch" in ref_sys.lower()
    assert "technical overview" in ref_sys.lower()

    # Fallback condensation must never break mid-sentence on "(m.in." or leave unclosed parens
    text_with_abbrev = (
        "Zbudowałem aplikację mobilno-chmurową (ponad 700 użytkowników) ułatwiającą dostęp do "
        "planów zajęć. Aplikacja zastępuje przestarzałe plany z systemu OptiCamp dla wielu "
        "wydziałów (m.in. WEiI, WM, WB) oraz dostarcza powiadomienia. "
        + ("Dodatkowe szczegóły wdrożenia i konfiguracji środowiska testowego w chmurze. " * 6)
    )
    condensed = _condense_project_description(text_with_abbrev, max_chars=320)
    assert "(m.in." not in condensed or "(m.in. WEiI, WM, WB)" in condensed
    assert condensed.count("(") == condensed.count(")")
    assert condensed.endswith(".")


def test_ground_certificates_reorders_filters_and_rejects_hallucinations() -> None:
    """_ground_certificates keeps AI selection and order in PL/EN while rejecting hallucinations."""
    base_sec: dict[str, Any] = {
        "id": "certificates",
        "type": "certificates",
        "title": "Certyfikaty",
        "items": [
            {"name": "CCNA Introduction", "issuer": "Cisco", "issue_date": "2020-06"},
            {"name": "Umiejętności Jutra AI 3.0", "issuer": "Google", "issue_date": "2026-06"},
            {"name": "LanguageCert C2", "issuer": "LanguageCert", "issue_date": "2022-11"},
        ],
    }
    tailored: dict[str, Any] = {
        "id": "certificates",
        "type": "certificates",
        "title": "Certyfikaty",
        "items": [
            {"name": "Umiejętności Jutra AI 3.0", "issuer": "Google", "issue_date": "2026-06"},
            {"name": "Fake AWS Architect", "issuer": "AWS", "issue_date": "2026-01"},
            {"name": "LanguageCert C2", "issuer": "LanguageCert", "issue_date": "2022-11"},
        ],
    }
    fb_ok: list[bool] = []
    grounded = _ground_certificates(base_sec, tailored, "pl", fallback_flag=fb_ok)
    assert [c["name"] for c in grounded["items"]] == [
        "Umiejętności Jutra AI 3.0",
        "LanguageCert C2",
    ]
    assert fb_ok == []

    # When LLM returns only hallucinated items, fall back to baseline and signal fallback_flag
    fb_empty: list[bool] = []
    grounded_fb = _ground_certificates(
        base_sec,
        {"id": "certificates", "items": [{"name": "Wymyślony certyfikat", "issuer": "X"}]},
        "pl",
        fallback_flag=fb_empty,
    )
    assert len(grounded_fb["items"]) == 3
    assert fb_empty == [True]


def test_ground_trainings_and_achievements_reorders_filters_and_preserves_descriptions() -> None:
    """_ground_trainings_or_achievements respects AI order & subset and signals fallback."""
    base_trainings: dict[str, Any] = {
        "id": "trainings",
        "type": "trainings",
        "title": "Szkolenia",
        "items": [
            {"name": "Bezpieczeństwo Windows", "organizer": "CYBER_MIL", "date": "2024-12"},
            {
                "name": "Warsztaty: Bielik w architekturach RAG",
                "organizer": "Community",
                "date": "2026-04",
                "description": "",
            },
        ],
    }
    tailored_trainings: dict[str, Any] = {
        "id": "trainings",
        "type": "trainings",
        "title": "Szkolenia",
        "items": [
            {
                "name": "Warsztaty: Bielik w architekturach RAG",
                "organizer": "Community",
                "date": "2026-04",
                "description": "Praktyczne budowanie pipeline RAG z polskim modelem LLM.",
            },
            {"name": "Wymyślony kurs ML", "organizer": "FakeOrg", "date": "2025-01"},
        ],
    }
    fb_ok: list[bool] = []
    grounded = _ground_trainings_or_achievements(
        base_trainings, tailored_trainings, "trainings", "pl", fallback_flag=fb_ok
    )
    assert len(grounded["items"]) == 1
    assert grounded["items"][0]["name"] == "Warsztaty: Bielik w architekturach RAG"
    assert grounded["items"][0]["description"].startswith("Praktyczne budowanie")
    assert fb_ok == []

    fb_empty: list[bool] = []
    grounded_fb = _ground_trainings_or_achievements(
        base_trainings, {"id": "trainings", "items": []}, "trainings", "pl", fallback_flag=fb_empty
    )
    assert len(grounded_fb["items"]) == 2
    assert fb_empty == [True]


@pytest.mark.asyncio
async def test_generate_cv_reports_partial_and_full_fallback_warnings_and_clears_on_refine(
    async_client: AsyncClient,
    sample_job_offer: JobOffer,
) -> None:
    """POST /api/v1/cv/generate records partial/full fallback warnings and clears on refine."""
    job = sample_job_offer

    preset_res = await async_client.post(
        "/api/v1/presets",
        json={
            "title": "Fallback Test Preset",
            "language": "pl",
            "layout_schema": {
                "language": "pl",
                "sections": [
                    {
                        "id": "summary",
                        "type": "summary",
                        "title": "O mnie",
                        "content": "Bazowe podsumowanie kandydata.",
                    },
                    {
                        "id": "skills",
                        "type": "skills",
                        "title": "Umiejętności",
                        "items": [{"category": "Backend", "skills": ["Python", "FastAPI"]}],
                    },
                    {
                        "id": "certificates",
                        "type": "certificates",
                        "title": "Certyfikaty",
                        "items": [
                            {
                                "name": "Umiejętności Jutra AI 3.0",
                                "issuer": "Google",
                                "issue_date": "2026-06",
                            }
                        ],
                    },
                    {
                        "id": "education",
                        "type": "education",
                        "title": "Edukacja",
                        "items": [
                            {
                                "institution": "Politechnika",
                                "degree": "Inż.",
                                "field_of_study": "Informatyka",
                            }
                        ],
                    },
                ],
            },
        },
    )
    assert preset_res.status_code == 201
    preset_id = preset_res.json()["id"]

    try:
        # 1. Partial fallback: em-dash summary, missing skills, hallucinated certificates
        partial_llm_output = {
            "job_title": "Trainee AI Engineer",
            "sections": [
                {
                    "id": "summary",
                    "type": "summary",
                    "title": "O mnie",
                    "content": "Tworzę narzędzia w Pythonie — wspieram automatyzację AI.",
                },
                {
                    "id": "certificates",
                    "type": "certificates",
                    "title": "Certyfikaty",
                    "items": [{"name": "Wymyślony Certyfikat", "issuer": "Fake"}],
                },
            ],
        }
        with patch(
            "app.services.cv_generator.llm_client.generate_json",
            AsyncMock(return_value=partial_llm_output),
        ):
            gen_partial = await async_client.post(
                "/api/v1/cv/generate",
                json={
                    "job_offer_id": str(job.id),
                    "preset_id": preset_id,
                    "language": "pl",
                    "sections": [
                        {"id": "summary", "mode": "ai"},
                        {"id": "skills", "mode": "ai"},
                        {"id": "certificates", "mode": "ai"},
                        {"id": "education", "mode": "raw"},
                    ],
                },
            )

        assert gen_partial.status_code == 201
        v1 = gen_partial.json()
        summary_sec = next(s for s in v1["layout_schema"]["sections"] if s["id"] == "summary")
        assert "\u2014" not in summary_sec["content"]
        assert "Pythonie, wspieram automatyzację AI." in summary_sec["content"]

        warnings_by_id = {w["section_id"]: w for w in v1["generation_warnings"]}
        assert set(warnings_by_id.keys()) == {"skills", "certificates"}
        assert warnings_by_id["skills"]["reason"] == "missing_from_llm"
        assert warnings_by_id["certificates"]["reason"] == "empty_or_invalid_output"
        assert "presetu bazowego" in warnings_by_id["skills"]["message"]

        # Persisted in DB
        get_v1 = await async_client.get(f"/api/v1/cv/{v1['id']}")
        assert get_v1.status_code == 200
        assert len(get_v1.json()["generation_warnings"]) == 2

        # Refining 'skills' clears only the 'skills' warning
        refine_output = {
            "change_explanation": "Uporządkowano umiejętności pod ofertę.",
            "block": {
                "id": "skills",
                "type": "skills",
                "title": "Umiejętności",
                "items": [{"category": "Backend", "skills": ["Python", "FastAPI"]}],
            },
        }
        with patch(
            "app.services.cv_generator.llm_client.generate_json",
            AsyncMock(return_value=refine_output),
        ):
            ref_res = await async_client.post(
                f"/api/v1/cv/{v1['id']}/refine-block",
                json={"block_id": "skills", "instruction": "Uporządkuj pod Python i FastAPI"},
            )
        assert ref_res.status_code == 200
        remaining = ref_res.json()["version"]["generation_warnings"]
        assert [w["section_id"] for w in remaining] == ["certificates"]

        # 2. Full LLM error fallback: warns for every AI section, excludes raw section
        with patch(
            "app.services.cv_generator.llm_client.generate_json",
            AsyncMock(side_effect=RuntimeError("LLM timeout")),
        ):
            gen_full_fb = await async_client.post(
                "/api/v1/cv/generate",
                json={
                    "job_offer_id": str(job.id),
                    "preset_id": preset_id,
                    "language": "pl",
                    "sections": [
                        {"id": "summary", "mode": "ai"},
                        {"id": "skills", "mode": "ai"},
                        {"id": "education", "mode": "raw"},
                    ],
                },
            )
        assert gen_full_fb.status_code == 201
        v2 = gen_full_fb.json()
        v2_warnings = {w["section_id"]: w for w in v2["generation_warnings"]}
        assert set(v2_warnings.keys()) == {"summary", "skills"}
        assert "education" not in v2_warnings
        assert all(w["reason"] == "llm_error" for w in v2_warnings.values())
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")


def test_clean_job_title_strips_recruitment_noise_and_keeps_core_role() -> None:
    """_clean_job_title removes gender/work-model/contract tags without harming tech roles."""
    assert _clean_job_title("Python Backend Developer (f/m/x)") == "Python Backend Developer"
    assert (
        _clean_job_title("Senior DevOps Engineer (m/k/x) - 100% Remote") == "Senior DevOps Engineer"
    )
    assert _clean_job_title("Flutter Developer (B2B / UoP)") == "Flutter Developer"
    assert _clean_job_title("Fullstack Engineer [Hybrid] | B2B") == "Fullstack Engineer"
    assert _clean_job_title("AI/ML Engineer (all genders)") == "AI/ML Engineer"
    assert _clean_job_title("C++ / Rust Developer (Remote)") == "C++ / Rust Developer"
    assert (
        _clean_job_title("Software Engineer - Python / FastAPI")
        == "Software Engineer - Python / FastAPI"
    )
    assert _clean_job_title("Junior Python Developer f/m/x") == "Junior Python Developer"
    assert _clean_job_title("   ") is None
    assert _clean_job_title(None) is None


def test_project_item_is_flagship_and_hybrid_slot_protection() -> None:
    """is_flagship defaults safely and protects 1 flagship slot under project capping/fallback."""
    p_default = ProjectItem(name="SimpleApp")
    assert p_default.is_flagship is False
    p_none = ProjectItem.model_validate({"name": "LegacyApp", "is_flagship": None})
    assert p_none.is_flagship is False
    p_flag = ProjectItem.model_validate({"name": "FlagshipApp", "is_flagship": True})
    assert p_flag.is_flagship is True

    job = JobOffer(
        company_name="BackendCorp",
        role_title="Python Backend Developer (f/m/x)",
        source_portal="justjoin",
        raw_payload={"description_text": "Python FastAPI PostgreSQL Docker"},
        structured_data={"tech_stack": ["Python", "FastAPI", "PostgreSQL", "Docker"]},
    )

    base_sec: dict[str, Any] = {
        "id": "projects",
        "type": "projects",
        "title": "Projekty",
        "items": [
            {
                "name": "FastAPI Core",
                "role": "Author",
                "description": "Async Python FastAPI PostgreSQL backend.",
                "technologies": ["Python", "FastAPI", "PostgreSQL"],
                "is_flagship": False,
            },
            {
                "name": "Docker Runner",
                "role": "Author",
                "description": "Python Docker orchestration service.",
                "technologies": ["Python", "Docker"],
                "is_flagship": False,
            },
            {
                "name": "Python CLI",
                "role": "Author",
                "description": "Small Python helper script.",
                "technologies": ["Python"],
                "is_flagship": False,
            },
            {
                "name": "CampusMobile",
                "role": "Creator",
                "description": "Production mobile app used by 2000+ students.",
                "technologies": ["Flutter", "Dart", "Firebase"],
                "is_flagship": True,
            },
        ],
    }

    # Case 1: LLM returns all 4 projects -> cap to 3 keeps 2 closest + 1 flagship
    tailored_all = {
        "id": "projects",
        "type": "projects",
        "title": "Projekty",
        "items": [
            {"name": "FastAPI Core", "description": "FastAPI service.", "technologies": ["Python"]},
            {"name": "Docker Runner", "description": "Docker tool.", "technologies": ["Docker"]},
            {"name": "Python CLI", "description": "CLI helper.", "technologies": ["Python"]},
            {
                "name": "CampusMobile",
                "description": "Flagship mobile app for 2000+ users.",
                "technologies": ["Flutter", "Dart"],
            },
        ],
    }
    capped = _ground_projects(base_sec, tailored_all, "pl", job=job, max_projects=3)
    assert [p["name"] for p in capped["items"]] == [
        "FastAPI Core",
        "Docker Runner",
        "CampusMobile",
    ]
    assert capped["items"][2]["is_flagship"] is True

    # Case 2: Deterministic fallback (LLM returned empty) -> still protects 1 flagship slot
    fb_flag: list[bool] = []
    fallback_proj = _ground_projects(
        base_sec,
        {"id": "projects", "items": []},
        "pl",
        job=job,
        max_projects=3,
        fallback_flag=fb_flag,
    )
    assert fb_flag == [True]
    assert [p["name"] for p in fallback_proj["items"]] == [
        "FastAPI Core",
        "Docker Runner",
        "CampusMobile",
    ]

    # Case 3: Budget == 1 -> picks single closest match without forcing flagship
    single = _ground_projects(base_sec, tailored_all, "pl", job=job, max_projects=1)
    assert [p["name"] for p in single["items"]] == ["FastAPI Core"]


def test_match_report_injection_and_t_shaped_audit_prompt() -> None:
    """User prompt includes match_report when available, and audit prompt follows T-shaped rules."""
    sample_match: dict[str, Any] = {
        "overall_score": 78,
        "positioning_summary": "Mocny backend w Pythonie, brak komercyjnego Kubernetesa.",
        "matched_keywords": ["Python", "FastAPI", "Docker"],
        "missing_requirements": ["Kubernetes"],
        "requirement_mappings": [
            {
                "requirement": "Konteneryzacja i orkiestracja",
                "status": "partial",
                "evidence": "Docker Compose i CI/CD w projektach.",
            }
        ],
        "recommendations": ["Podkreśl fundamenty konteneryzacji i CI/CD."],
    }

    prompt_with = build_cv_generation_user_prompt(
        role="Python Backend Engineer",
        company="Acme",
        target_language="pl",
        structured_data={"tech_stack": ["Python", "FastAPI", "Kubernetes"]},
        raw_payload={"description_text": "Backend role"},
        baseline_sections=[],
        ai_sections=[{"id": "summary", "type": "summary", "title": "O mnie", "content": ""}],
        custom_instructions=None,
        tailoring_mode="full",
        match_report=sample_match,
    )
    assert "ANALIZA DOPASOWANIA" in prompt_with
    assert "Konteneryzacja i orkiestracja" in prompt_with
    assert "missing_requirements" in prompt_with

    prompt_without = build_cv_generation_user_prompt(
        role="Python Backend Engineer",
        company="Acme",
        target_language="pl",
        structured_data={"tech_stack": ["Python"]},
        raw_payload={"description_text": "Backend role"},
        baseline_sections=[],
        ai_sections=[{"id": "summary", "type": "summary", "title": "O mnie", "content": ""}],
        custom_instructions=None,
        tailoring_mode="full",
        match_report=None,
    )
    assert "ANALIZA DOPASOWANIA" not in prompt_without

    ref_sys, ref_user = build_block_refinement_prompts(
        target_language="pl",
        job_role="Python Backend Engineer",
        job_company="Acme",
        job_structured={},
        job_desc="Python FastAPI",
        cand_name="Jan Kowalski",
        cand_sections=[],
        other_cv_sections=[],
        target_block={"id": "skills", "type": "skills", "title": "Umiejętności", "items": []},
        instruction="Uporządkuj umiejętności",
        match_report=sample_match,
    )
    assert "MODEL T-SHAPED" in ref_sys
    assert "ANALIZA DOPASOWANIA" in ref_user

    audit_sys, _ = build_visual_audit_prompts(
        job_role="Python Backend Engineer",
        job_company="Acme",
        job_structured={},
        job_desc="Python FastAPI",
        layout_schema={"sections": [{"id": "skills", "type": "skills"}]},
        page_count=1,
        has_pdf_attachment=False,
    )
    assert "MODEL T-SHAPED" in audit_sys
    assert "projektem flagowym" in audit_sys


@pytest.mark.asyncio
async def test_generate_cv_passes_match_report_and_cleans_job_title(
    async_client: AsyncClient,
    sample_job_offer: JobOffer,
) -> None:
    """POST /api/v1/cv/generate forwards match_report to LLM and strips noise from job_title."""
    from tests.conftest import test_session_factory

    async with test_session_factory() as session:
        db_job = await session.get(JobOffer, sample_job_offer.id)
        assert db_job is not None
        db_job.role_title = "Python Backend Developer (f/m/x) - 100% Remote"
        db_job.match_report = {
            "overall_score": 82,
            "positioning_summary": "Dobre dopasowanie w Pythonie i FastAPI.",
            "matched_keywords": ["Python", "FastAPI"],
            "missing_requirements": ["Kafka"],
            "requirement_mappings": [],
            "recommendations": ["Wyeksponuj projekt API Gateway."],
        }
        await session.commit()

    preset_id = await _create_test_preset(async_client, "Match Report & Clean Title Preset")
    try:
        captured_prompts: dict[str, str] = {}

        async def _capture_llm(**kwargs: Any) -> dict[str, Any]:
            captured_prompts["user_prompt"] = str(kwargs.get("user_prompt") or "")
            return {
                "job_title": "Python Backend Developer (f/m/x) - 100% Remote",
                "sections": [
                    {
                        "id": "summary",
                        "type": "summary",
                        "title": "O mnie",
                        "content": "Absolwent informatyki budujący API w Pythonie i FastAPI.",
                    }
                ],
            }

        with patch("app.services.cv_generator.llm_client.generate_json", side_effect=_capture_llm):
            resp = await async_client.post(
                "/api/v1/cv/generate",
                json={
                    "job_offer_id": str(sample_job_offer.id),
                    "preset_id": preset_id,
                    "language": "pl",
                    "sections": [{"id": "summary", "mode": "ai"}],
                },
            )

        assert resp.status_code == 201
        data = resp.json()
        assert data["layout_schema"]["job_title"] == "Python Backend Developer"
        assert "ANALIZA DOPASOWANIA" in captured_prompts["user_prompt"]
        assert "Wyeksponuj projekt API Gateway." in captured_prompts["user_prompt"]
    finally:
        await async_client.delete(f"/api/v1/presets/{preset_id}")
