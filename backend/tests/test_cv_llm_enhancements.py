"""Tests for upgraded CV LLM pipeline: dynamic schemas, match report, page budget, grounding,
enhanced block refinement (preview_only, item_index, grounding), and multimodal PDF audit."""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient

from app.models.job import JobOffer
from app.services.cv_generator import (
    _build_dynamic_cv_generation_schema,
    _ground_skills,
)
from app.services.cv_prompts import build_cv_generation_user_prompt


def test_dynamic_cv_generation_schema_has_no_defs_or_refs_and_orders_match_report_first() -> None:
    """Dynamic schema must inline all types, omit $defs/$ref, and place match_report first."""
    ai_sections = [
        {"id": "summary", "type": "summary", "title": "O mnie", "content": "Dev"},
        {"id": "skills", "type": "skills", "title": "Umiejętności", "items": []},
    ]
    schema = _build_dynamic_cv_generation_schema(ai_sections, include_match_report=True)

    assert "$defs" not in schema
    assert "$ref" not in str(schema)
    assert list(schema["properties"].keys())[0] == "match_report"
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
async def test_generate_cv_persists_match_report_and_runs_page_budget_compression(
    async_client: AsyncClient,
    sample_job_offer: JobOffer,
) -> None:
    """CV generation saves match_report and triggers 1-pass compression when over target_pages."""
    preset_id = await _create_test_preset(async_client, "Enhancements Budget Preset")
    try:
        first_llm_response: dict[str, Any] = {
            "match_report": {
                "overall_score": 82,
                "positioning_summary": "Silne dopasowanie backendowe w Python i FastAPI.",
                "matched_keywords": ["Python", "FastAPI"],
                "missing_requirements": ["Kubernetes"],
                "requirement_mappings": [
                    {
                        "requirement": "FastAPI",
                        "evidence": "Projekt API Gateway w FastAPI",
                        "status": "matched",
                    },
                    {
                        "requirement": "Kubernetes",
                        "evidence": "Brak w bazie wiedzy kandydata",
                        "status": "missing",
                    },
                ],
                "recommendations": [
                    "Dodaj informacje o konteneryzacji jeśli masz takie doświadczenie."
                ],
            },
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
        assert data["match_report"] is not None
        assert data["match_report"]["overall_score"] == 82
        assert data["match_report"]["page_count"] == 1
        assert data["match_report"]["target_pages"] == 1
        assert data["match_report"]["page_budget_compressed"] is True
        assert "Kubernetes" in data["match_report"]["missing_requirements"]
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
