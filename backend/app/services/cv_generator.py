"""Service handling AI resume synthesis, archetype baseline resolution, and versioning."""

from __future__ import annotations

import copy
import json
import logging
import re
from typing import TYPE_CHECKING, Any
from uuid import UUID

from fastapi import HTTPException, status
from pydantic import BaseModel, TypeAdapter, ValidationError
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.models.candidate import CandidateProfile
from app.models.cv import CVVersion
from app.models.job import JobOffer
from app.models.preset import BaseCVPreset
from app.models.settings import AppSettings
from app.schemas.candidate import (
    AchievementsSectionBlock,
    CandidateSectionBlock,
    CertificatesSectionBlock,
    ClauseSectionBlock,
    CustomSectionBlock,
    EducationSectionBlock,
    ExperienceSectionBlock,
    InterestsSectionBlock,
    LanguagesSectionBlock,
    PageBreakSectionBlock,
    ProjectsSectionBlock,
    SkillsSectionBlock,
    SummarySectionBlock,
    TrainingsSectionBlock,
)
from app.schemas.cv import CVGenerateRequest, CVLayoutSchema, CVTailoredLLMOutput
from app.services.cv_prompts import (
    SECTION_DEFAULT_TITLES,
    build_cv_generation_system_prompt,
    build_cv_generation_user_prompt,
)
from app.services.heuristic_job_parser import prepare_description_for_llm
from app.services.llm_client import llm_client

if TYPE_CHECKING:
    from app.schemas.settings import AITasksConfig

logger = logging.getLogger(__name__)

_SECTION_TITLE_ALIASES: dict[str, dict[str, set[str]]] = {
    "summary": {
        "pl": {"o mnie", "podsumowanie zawodowe", "podsumowanie", "profil zawodowy"},
        "en": {"professional summary", "summary", "about me", "profile"},
    },
    "skills": {
        "pl": {"umiejętności", "umiejętności techniczne", "kompetencje"},
        "en": {"skills", "technical skills"},
    },
    "experience": {
        "pl": {"doświadczenie zawodowe", "doświadczenie"},
        "en": {"work experience", "experience", "professional experience"},
    },
    "projects": {
        "pl": {"projekty", "wybrane projekty"},
        "en": {"projects", "featured projects"},
    },
    "education": {
        "pl": {"edukacja", "wykształcenie"},
        "en": {"education"},
    },
    "certificates": {
        "pl": {"certyfikaty", "certyfikaty i uprawnienia"},
        "en": {"certificates", "certifications"},
    },
    "languages": {
        "pl": {"znajomość języków", "języki", "języki obce"},
        "en": {"languages"},
    },
    "trainings": {
        "pl": {"szkolenia", "kursy i szkolenia", "kursy"},
        "en": {"trainings & courses", "trainings", "courses"},
    },
    "achievements": {
        "pl": {"osiągnięcia", "nagrody i osiągnięcia"},
        "en": {"achievements", "awards"},
    },
    "interests": {
        "pl": {"zainteresowania", "hobby"},
        "en": {"interests", "hobbies"},
    },
    "clause": {
        "pl": {"klauzula rodo", "rodo", "klauzula"},
        "en": {"gdpr clause", "gdpr"},
    },
}

_BLOCK_MODEL_MAP: dict[str, type[BaseModel]] = {
    "summary": SummarySectionBlock,
    "skills": SkillsSectionBlock,
    "experience": ExperienceSectionBlock,
    "projects": ProjectsSectionBlock,
    "education": EducationSectionBlock,
    "certificates": CertificatesSectionBlock,
    "languages": LanguagesSectionBlock,
    "trainings": TrainingsSectionBlock,
    "achievements": AchievementsSectionBlock,
    "interests": InterestsSectionBlock,
    "clause": ClauseSectionBlock,
    "pagebreak": PageBreakSectionBlock,
    "custom": CustomSectionBlock,
}


def _build_section_mode_map(sections: list[Any]) -> dict[str, str]:
    """Extract section_id -> mode mapping from CVGenerateRequest.sections."""
    section_mode_map: dict[str, str] = {}
    for s in sections:
        if hasattr(s, "id"):
            section_mode_map[str(s.id)] = str(getattr(s, "mode", "ai"))
        elif isinstance(s, dict):
            sec_id = str(s.get("id") or "")
            if sec_id:
                section_mode_map[sec_id] = str(s.get("mode", "ai"))
        elif isinstance(s, str) and s:
            section_mode_map[s] = "ai"
    return section_mode_map


def _localize_section_title(title: str | None, sec_type: str, target_language: str) -> str:
    """Localize standard default section titles when target_language differs."""
    lang = "en" if target_language == "en" else "pl"
    other_lang = "pl" if lang == "en" else "en"
    defaults = SECTION_DEFAULT_TITLES.get(sec_type)
    if not defaults:
        return (title or "").strip()

    cleaned = (title or "").strip()
    if not cleaned:
        return defaults[lang]

    lowered = cleaned.lower()
    if lowered == defaults[other_lang].lower():
        return defaults[lang]

    other_aliases = _SECTION_TITLE_ALIASES.get(sec_type, {}).get(other_lang, set())
    if lowered in other_aliases:
        return defaults[lang]

    return cleaned


def _localized_gdpr_clause(company: str, target_language: str) -> str:
    """Return a company-specific GDPR/RODO consent text in the requested language."""
    if target_language == "en":
        return (
            f"I hereby consent to my personal data being processed by {company} "
            "for the recruitment process in accordance with GDPR."
        )
    return (
        f"Wyrażam zgodę na przetwarzanie moich danych osobowych przez {company} "
        "dla potrzeb niezbędnych do realizacji procesu rekrutacji zgodnie z RODO."
    )


def _extract_job_keywords(job: JobOffer) -> list[str]:
    """Collect normalized job tech/requirement keywords from structured_data or raw_payload."""
    keywords: list[str] = []
    if job.structured_data and isinstance(job.structured_data, dict):
        for key in ("tech_stack", "must_have", "nice_to_have"):
            val = job.structured_data.get(key)
            if isinstance(val, list):
                keywords.extend(str(item).strip() for item in val if str(item).strip())
    if not keywords and job.raw_payload and isinstance(job.raw_payload, dict):
        for key in ("tech_stack_raw", "must_have_raw", "nice_to_have_raw", "requirements_raw"):
            val = job.raw_payload.get(key)
            if isinstance(val, list):
                keywords.extend(str(item).strip() for item in val if str(item).strip())
    return keywords


def _skill_matches_job(skill: str, job_keywords_lower: list[str]) -> bool:
    """Check whether an existing candidate skill matches any job keyword."""
    skill_low = skill.strip().lower()
    if not skill_low:
        return False
    for kw in job_keywords_lower:
        if kw == skill_low:
            return True
        if len(skill_low) >= 2 and re.search(
            rf"(?<![A-Za-z0-9_]){re.escape(skill_low)}(?![A-Za-z0-9_])", kw
        ):
            return True
        if len(kw) >= 2 and re.search(
            rf"(?<![A-Za-z0-9_]){re.escape(kw)}(?![A-Za-z0-9_])", skill_low
        ):
            return True
    return False


def _ground_summary_or_clause(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    sec_type: str,
    company: str,
    target_language: str,
) -> dict[str, Any]:
    """Sanitize summary or clause block with non-empty content fallback."""
    sec_id = str(base_sec.get("id") or sec_type)
    raw_content = (
        matching_tailored.get("content")
        or matching_tailored.get("text")
        or matching_tailored.get("summary")
    )
    content = raw_content.strip() if isinstance(raw_content, str) else ""
    if not content:
        if sec_type == "clause":
            content = _localized_gdpr_clause(company, target_language)
        else:
            base_content = base_sec.get("content") or base_sec.get("text") or ""
            content = base_content.strip() if isinstance(base_content, str) else ""

    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        sec_type,
        target_language,
    )
    return {
        "id": sec_id,
        "type": sec_type,
        "title": title,
        "content": content,
    }


def _ground_skills(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    target_language: str,
) -> dict[str, Any]:
    """Normalize and validate skills categories and deduplicated skill lists."""
    raw_items = matching_tailored.get("items")
    normalized_items: list[dict[str, Any]] = []
    default_cat = "Skills" if target_language == "en" else "Umiejętności"

    if isinstance(raw_items, list) and raw_items:
        if all(isinstance(x, str) for x in raw_items):
            deduped: list[str] = []
            seen: set[str] = set()
            for raw_sk in raw_items:
                cleaned = raw_sk.strip()
                if cleaned and cleaned.lower() not in seen:
                    seen.add(cleaned.lower())
                    deduped.append(cleaned)
            if deduped:
                base_items = base_sec.get("items") or []
                first_cat = (
                    base_items[0].get("category")
                    if base_items and isinstance(base_items[0], dict)
                    else None
                )
                normalized_items.append(
                    {"category": str(first_cat or default_cat), "skills": deduped}
                )
        else:
            for item in raw_items:
                if not isinstance(item, dict):
                    continue
                cat = str(item.get("category") or "").strip() or default_cat
                raw_sk = item.get("skills")
                raw_list: list[str]
                if isinstance(raw_sk, str):
                    raw_list = [part.strip() for part in raw_sk.split(",") if part.strip()]
                elif isinstance(raw_sk, list):
                    raw_list = [
                        str(s).strip()
                        for s in raw_sk
                        if isinstance(s, str | int | float) and str(s).strip()
                    ]
                else:
                    raw_list = []

                clean_skills: list[str] = []
                seen_sk: set[str] = set()
                for sk in raw_list:
                    if sk.lower() not in seen_sk:
                        seen_sk.add(sk.lower())
                        clean_skills.append(sk)
                if clean_skills:
                    normalized_items.append({"category": cat, "skills": clean_skills})

    if not normalized_items:
        normalized_items = copy.deepcopy(base_sec.get("items") or [])

    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        "skills",
        target_language,
    )
    return {
        "id": str(base_sec.get("id") or "skills"),
        "type": "skills",
        "title": title,
        "items": normalized_items,
    }


def _ground_experience(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    target_company: str,
    target_language: str,
) -> dict[str, Any]:
    """Ground experience entries against baseline without multi-role collisions."""
    base_items = [x for x in (base_sec.get("items") or []) if isinstance(x, dict)]
    t_items = [x for x in (matching_tailored.get("items") or []) if isinstance(x, dict)]
    target_company_lower = target_company.strip().lower()
    used_tailored_indices: set[int] = set()
    grounded_items: list[dict[str, Any]] = []

    for idx, base_item in enumerate(base_items):
        grounded_item = copy.deepcopy(base_item)
        base_comp_lower = str(base_item.get("company") or "").strip().lower()
        base_pos_lower = str(base_item.get("position") or "").strip().lower()
        base_start_lower = str(base_item.get("start_date") or "").strip().lower()

        def _is_valid_candidate(t_idx: int, base_comp: str = base_comp_lower) -> bool:
            if t_idx in used_tailored_indices:
                return False
            cand_comp = str(t_items[t_idx].get("company") or "").strip().lower()
            if target_company_lower and cand_comp == target_company_lower:
                # Reject target-company hallucination only when candidate never worked there
                if base_comp != target_company_lower:
                    return False
            return True

        matched_idx: int | None = None

        # Priority 1: (company, position)
        if base_comp_lower and base_pos_lower:
            for t_idx, cand in enumerate(t_items):
                if not _is_valid_candidate(t_idx):
                    continue
                if (
                    str(cand.get("company") or "").strip().lower() == base_comp_lower
                    and str(cand.get("position") or "").strip().lower() == base_pos_lower
                ):
                    matched_idx = t_idx
                    break

        # Priority 2: (company, start_date)
        if matched_idx is None and base_comp_lower and base_start_lower:
            for t_idx, cand in enumerate(t_items):
                if not _is_valid_candidate(t_idx):
                    continue
                if (
                    str(cand.get("company") or "").strip().lower() == base_comp_lower
                    and str(cand.get("start_date") or "").strip().lower() == base_start_lower
                ):
                    matched_idx = t_idx
                    break

        # Priority 3: position
        if matched_idx is None and base_pos_lower:
            for t_idx, cand in enumerate(t_items):
                if not _is_valid_candidate(t_idx):
                    continue
                if str(cand.get("position") or "").strip().lower() == base_pos_lower:
                    matched_idx = t_idx
                    break

        # Priority 4: positional index
        if matched_idx is None and idx < len(t_items) and _is_valid_candidate(idx):
            matched_idx = idx

        if matched_idx is not None:
            used_tailored_indices.add(matched_idx)
            matched_t = t_items[matched_idx]

            # Allow translated position only for English CVs
            cand_pos = matched_t.get("position")
            if target_language == "en" and isinstance(cand_pos, str) and cand_pos.strip():
                grounded_item["position"] = cand_pos.strip()

            raw_hl = matched_t.get("highlights")
            if isinstance(raw_hl, list):
                clean_hl = [
                    str(h).strip()
                    for h in raw_hl
                    if isinstance(h, str | int | float) and str(h).strip()
                ]
                if clean_hl:
                    grounded_item["highlights"] = clean_hl

        grounded_items.append(grounded_item)

    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        "experience",
        target_language,
    )
    return {
        "id": str(base_sec.get("id") or "experience"),
        "type": "experience",
        "title": title,
        "items": grounded_items,
    }


def _ground_projects(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    target_language: str,
    custom_instructions: str | None = None,
) -> dict[str, Any]:
    """Ground selected projects against baseline and enforce custom_instructions pinning."""
    base_items = [x for x in (base_sec.get("items") or []) if isinstance(x, dict)]
    t_items = [x for x in (matching_tailored.get("items") or []) if isinstance(x, dict)]
    used_base_indices: set[int] = set()
    grounded_projects: list[dict[str, Any]] = []

    for candidate_t in t_items:
        cand_name_lower = str(candidate_t.get("name") or "").strip().lower()
        if not cand_name_lower:
            continue

        matched_idx: int | None = None
        # Pass 1: exact case-insensitive match
        for b_idx, base_item in enumerate(base_items):
            if b_idx in used_base_indices:
                continue
            if str(base_item.get("name") or "").strip().lower() == cand_name_lower:
                matched_idx = b_idx
                break

        # Pass 2: substring or token overlap match
        if matched_idx is None and len(cand_name_lower) >= 3:
            cand_tokens = set(re.findall(r"[a-z0-9]{3,}", cand_name_lower))
            for b_idx, base_item in enumerate(base_items):
                if b_idx in used_base_indices:
                    continue
                base_name_lower = str(base_item.get("name") or "").strip().lower()
                if not base_name_lower:
                    continue
                if len(base_name_lower) >= 3 and (
                    cand_name_lower in base_name_lower or base_name_lower in cand_name_lower
                ):
                    matched_idx = b_idx
                    break
                base_tokens = set(re.findall(r"[a-z0-9]{3,}", base_name_lower))
                if cand_tokens and base_tokens:
                    overlap = cand_tokens & base_tokens
                    threshold = max(1, (min(len(cand_tokens), len(base_tokens)) + 1) // 2)
                    if len(overlap) >= threshold:
                        matched_idx = b_idx
                        break

        if matched_idx is not None:
            used_base_indices.add(matched_idx)
            grounded_proj = copy.deepcopy(base_items[matched_idx])

            cand_role = candidate_t.get("role")
            if target_language == "en" and isinstance(cand_role, str) and cand_role.strip():
                grounded_proj["role"] = cand_role.strip()

            cand_desc = candidate_t.get("description")
            if isinstance(cand_desc, str) and cand_desc.strip():
                grounded_proj["description"] = cand_desc.strip()

            raw_tech = candidate_t.get("technologies")
            if isinstance(raw_tech, list):
                clean_tech = [
                    str(t).strip()
                    for t in raw_tech
                    if isinstance(t, str | int | float) and str(t).strip()
                ]
                if clean_tech:
                    grounded_proj["technologies"] = clean_tech

            grounded_projects.append(grounded_proj)

    # Pin baseline projects explicitly mentioned in custom_instructions (placed first if omitted)
    if custom_instructions:
        instr_lower = custom_instructions.lower()
        pinned_to_prepend: list[dict[str, Any]] = []
        for b_idx, base_item in enumerate(base_items):
            base_name = str(base_item.get("name") or "").strip()
            if len(base_name) >= 3 and base_name.lower() in instr_lower:
                if b_idx not in used_base_indices:
                    used_base_indices.add(b_idx)
                    pinned_to_prepend.append(copy.deepcopy(base_item))
        if pinned_to_prepend:
            grounded_projects = pinned_to_prepend + grounded_projects

    if not grounded_projects:
        grounded_projects = copy.deepcopy(base_items)

    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        "projects",
        target_language,
    )
    return {
        "id": str(base_sec.get("id") or "projects"),
        "type": "projects",
        "title": title,
        "items": grounded_projects,
    }


def _ground_education(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    target_language: str,
) -> dict[str, Any]:
    """Preserve factual education records; allow degree/field/institution translation in EN."""
    base_items = [x for x in (base_sec.get("items") or []) if isinstance(x, dict)]
    t_items = matching_tailored.get("items")
    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        "education",
        target_language,
    )

    if target_language == "en" and isinstance(t_items, list) and t_items:
        grounded_edu: list[dict[str, Any]] = []
        for idx, base_item in enumerate(base_items):
            item = copy.deepcopy(base_item)
            matched_t = t_items[idx] if idx < len(t_items) else None
            if isinstance(matched_t, dict):
                for field in ("degree", "field_of_study", "institution"):
                    val = matched_t.get(field)
                    if isinstance(val, str) and val.strip():
                        item[field] = val.strip()
            grounded_edu.append(item)
        return {
            "id": str(base_sec.get("id") or "education"),
            "type": "education",
            "title": title,
            "items": grounded_edu,
        }

    result = copy.deepcopy(base_sec)
    result["title"] = title
    return result


def _ground_certificates(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    target_language: str,
) -> dict[str, Any]:
    """Preserve factual certificates; allow name/issuer translation in EN."""
    base_items = [x for x in (base_sec.get("items") or []) if isinstance(x, dict)]
    t_items = matching_tailored.get("items")
    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        "certificates",
        target_language,
    )

    if target_language == "en" and isinstance(t_items, list) and t_items:
        grounded_certs: list[dict[str, Any]] = []
        for idx, base_item in enumerate(base_items):
            item = copy.deepcopy(base_item)
            matched_t = t_items[idx] if idx < len(t_items) else None
            if isinstance(matched_t, dict):
                for field in ("name", "issuer"):
                    val = matched_t.get(field)
                    if isinstance(val, str) and val.strip():
                        item[field] = val.strip()
            grounded_certs.append(item)
        return {
            "id": str(base_sec.get("id") or "certificates"),
            "type": "certificates",
            "title": title,
            "items": grounded_certs,
        }

    result = copy.deepcopy(base_sec)
    result["title"] = title
    return result


def _ground_languages(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    target_language: str,
) -> dict[str, Any]:
    """Ground languages against exact baseline count; allow EN translation of name/level."""
    base_items = [x for x in (base_sec.get("items") or []) if isinstance(x, dict)]
    t_items = matching_tailored.get("items")
    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        "languages",
        target_language,
    )

    if target_language == "en" and isinstance(t_items, list) and t_items:
        grounded_langs: list[dict[str, Any]] = []
        for idx, base_item in enumerate(base_items):
            item = copy.deepcopy(base_item)
            matched_t = t_items[idx] if idx < len(t_items) else None
            if isinstance(matched_t, dict):
                for field in ("name", "level"):
                    val = matched_t.get(field)
                    if isinstance(val, str) and val.strip():
                        item[field] = val.strip()
            grounded_langs.append(item)
        return {
            "id": str(base_sec.get("id") or "languages"),
            "type": "languages",
            "title": title,
            "items": grounded_langs,
        }

    result = copy.deepcopy(base_sec)
    result["title"] = title
    return result


def _ground_trainings_or_achievements(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    sec_type: str,
    target_language: str,
) -> dict[str, Any]:
    """Ground trainings/achievements against baseline items; allow refined description."""
    key_field = "name" if sec_type == "trainings" else "title"
    base_items = [x for x in (base_sec.get("items") or []) if isinstance(x, dict)]
    t_items = [x for x in (matching_tailored.get("items") or []) if isinstance(x, dict)]
    used_indices: set[int] = set()
    grounded_items: list[dict[str, Any]] = []

    for idx, base_item in enumerate(base_items):
        item = copy.deepcopy(base_item)
        base_key = str(base_item.get(key_field) or "").strip().lower()
        matched_idx: int | None = None

        if base_key:
            for t_idx, cand in enumerate(t_items):
                if t_idx in used_indices:
                    continue
                if str(cand.get(key_field) or "").strip().lower() == base_key:
                    matched_idx = t_idx
                    break

        if matched_idx is None and idx < len(t_items) and idx not in used_indices:
            matched_idx = idx

        if matched_idx is not None:
            used_indices.add(matched_idx)
            cand_desc = t_items[matched_idx].get("description")
            if isinstance(cand_desc, str) and cand_desc.strip():
                item["description"] = cand_desc.strip()

        grounded_items.append(item)

    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        sec_type,
        target_language,
    )
    return {
        "id": str(base_sec.get("id") or sec_type),
        "type": sec_type,
        "title": title,
        "items": grounded_items,
    }


def _ground_interests(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    target_language: str,
) -> dict[str, Any]:
    """Normalize interests block ensuring list[str] items and non-None str content."""
    raw_items = matching_tailored.get("items")
    if isinstance(raw_items, list):
        clean_items = [
            str(x).strip() for x in raw_items if isinstance(x, str | int | float) and str(x).strip()
        ]
    else:
        clean_items = copy.deepcopy(base_sec.get("items") or [])

    raw_content = matching_tailored.get("content")
    if isinstance(raw_content, str):
        content = raw_content.strip()
    else:
        base_c = base_sec.get("content")
        content = base_c.strip() if isinstance(base_c, str) else ""

    if not clean_items and not content:
        clean_items = copy.deepcopy(base_sec.get("items") or [])
        base_c = base_sec.get("content")
        content = base_c.strip() if isinstance(base_c, str) else ""

    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        "interests",
        target_language,
    )
    return {
        "id": str(base_sec.get("id") or "interests"),
        "type": "interests",
        "title": title,
        "items": clean_items,
        "content": content,
    }


def _ground_custom(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    target_language: str,
) -> dict[str, Any]:
    """Normalize custom section block, falling back to baseline if malformed."""
    sec_id = str(base_sec.get("id") or "custom")
    sec_type = str(base_sec.get("type") or "custom")
    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        sec_type,
        target_language,
    )

    raw_content = matching_tailored.get("content")
    if raw_content is None:
        content: str | None = None
    elif isinstance(raw_content, str):
        content = raw_content.strip() or None
    else:
        return copy.deepcopy(base_sec)

    raw_items = matching_tailored.get("items")
    if raw_items is None:
        items: list[str] = copy.deepcopy(base_sec.get("items") or [])
    elif isinstance(raw_items, list):
        items = [
            str(x).strip() for x in raw_items if isinstance(x, str | int | float) and str(x).strip()
        ]
    else:
        return copy.deepcopy(base_sec)

    if content is None and not items and (base_sec.get("content") or base_sec.get("items")):
        return copy.deepcopy(base_sec)

    return {
        "id": sec_id,
        "type": sec_type,
        "title": title,
        "content": content,
        "items": items,
    }


class CVGeneratorService:
    """Service handling AI resume synthesis, archetype baseline resolution, and versioning."""

    async def _resolve_baseline(
        self,
        request: CVGenerateRequest,
        db: AsyncSession,
    ) -> tuple[dict[str, Any], str, dict[str, Any]]:
        """Resolve baseline layout schema and candidate contact info from preset or profile."""
        stmt_cand = select(CandidateProfile).limit(1)
        res_cand = await db.execute(stmt_cand)
        candidate = res_cand.scalar_one_or_none()

        full_name = candidate.full_name if candidate else "Jan Kowalski"
        contact_info = candidate.contact_info if candidate else {}

        job_title: str | None = None
        styling: dict[str, Any] | None = None
        if request.preset_id:
            stmt_preset = select(BaseCVPreset).where(BaseCVPreset.id == request.preset_id)
            res_preset = await db.execute(stmt_preset)
            preset = res_preset.scalar_one_or_none()
            if not preset:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Base CV Preset with ID '{request.preset_id}' not found",
                )
            if isinstance(preset.layout_schema, dict):
                raw_sections = preset.layout_schema.get("sections", [])
                job_title = preset.layout_schema.get("job_title") or preset.title
                if isinstance(preset.layout_schema.get("styling"), dict):
                    styling = copy.deepcopy(preset.layout_schema["styling"])
            else:
                raw_sections = (
                    preset.layout_schema if isinstance(preset.layout_schema, list) else []
                )
                job_title = preset.title
        else:
            raw_sections = candidate.sections if candidate else []
            if candidate and isinstance(candidate.contact_info, dict):
                job_title = candidate.contact_info.get("job_title")

        section_mode_map = _build_section_mode_map(request.sections)

        active_sections: list[dict[str, Any]] = []
        if request.sections:
            for sec in raw_sections:
                if not isinstance(sec, dict):
                    continue
                sec_id = sec.get("id") or sec.get("type")
                sec_type = sec.get("type") or sec_id
                mode = section_mode_map.get(str(sec_id))
                if mode == "off":
                    continue
                if sec_type == "pagebreak" or mode is not None or not section_mode_map:
                    active_sections.append(copy.deepcopy(sec))
        else:
            active_sections = [copy.deepcopy(s) for s in raw_sections if isinstance(s, dict)]

        baseline_payload: dict[str, Any] = {
            "full_name": full_name,
            "job_title": job_title,
            "contact_info": contact_info,
            "language": request.language,
            "sections": active_sections,
        }
        if styling is not None:
            baseline_payload["styling"] = styling

        return baseline_payload, full_name, contact_info

    def _apply_deterministic_tailoring(
        self,
        baseline: dict[str, Any],
        job: JobOffer,
        tailoring_mode: str,
        section_mode_map: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        """Deterministic tailoring fallback without fabricating skills or appending sections."""
        result = copy.deepcopy(baseline)
        if not result.get("job_title") and job.role_title:
            result["job_title"] = job.role_title

        sections = result.get("sections", [])
        company = job.company_name or "Pracodawca"
        role = job.role_title or "Specjalista"
        lang = "en" if result.get("language") == "en" else "pl"
        mode_map = section_mode_map or {}

        job_keywords_lower = [kw.lower() for kw in _extract_job_keywords(job)]

        for sec in sections:
            if not isinstance(sec, dict):
                continue
            sec_id = str(sec.get("id") or sec.get("type") or "")
            sec_type = str(sec.get("type") or sec_id)

            if sec_type == "pagebreak" or mode_map.get(sec_id, "ai") != "ai":
                continue

            if tailoring_mode == "targeted_summary_keywords" and sec_type not in (
                "summary",
                "skills",
                "clause",
            ):
                continue

            sec["title"] = _localize_section_title(sec.get("title"), sec_type, lang)

            if sec_type == "summary":
                orig_summary = str(sec.get("content") or sec.get("text") or "").strip()
                if lang == "en":
                    suffix = f"Motivated to contribute as {role} at {company}."
                else:
                    suffix = f"Zmotywowany do wniesienia wartości jako {role} w zespole {company}."
                sec["content"] = (
                    f"{orig_summary.rstrip('. ')}. {suffix}" if orig_summary else suffix
                )

            elif sec_type == "skills" and job_keywords_lower:
                items = sec.get("items", [])
                if isinstance(items, list):
                    for cat in items:
                        if not isinstance(cat, dict) or not isinstance(cat.get("skills"), list):
                            continue
                        existing = [str(s) for s in cat["skills"] if str(s).strip()]
                        matched = [s for s in existing if _skill_matches_job(s, job_keywords_lower)]
                        rest = [
                            s for s in existing if not _skill_matches_job(s, job_keywords_lower)
                        ]
                        cat["skills"] = matched + rest

            elif sec_type == "clause":
                sec["content"] = _localized_gdpr_clause(company, lang)

        result["sections"] = sections
        return result

    def _sanitize_and_ground_tailored_sections(
        self,
        baseline_sections: list[dict[str, Any]],
        tailored_sections: list[dict[str, Any]],
        job: JobOffer,
        tailoring_mode: str,
        section_mode_map: dict[str, str] | None = None,
        target_language: str = "pl",
        custom_instructions: str | None = None,
    ) -> list[dict[str, Any]]:
        """Ground tailored sections in baseline factual data to eliminate hallucinations."""
        sanitized_sections: list[dict[str, Any]] = []
        company = job.company_name or "Pracodawca"
        mode_map = section_mode_map or {}

        for base_sec in baseline_sections:
            sec_id = str(base_sec.get("id") or base_sec.get("type") or "")
            sec_type = str(base_sec.get("type") or sec_id)
            mode = mode_map.get(sec_id, "ai")

            if sec_type == "pagebreak" or mode == "raw":
                sanitized_sections.append(copy.deepcopy(base_sec))
                continue

            if tailoring_mode == "targeted_summary_keywords" and sec_type not in (
                "summary",
                "skills",
                "clause",
            ):
                sanitized_sections.append(copy.deepcopy(base_sec))
                continue

            matching_tailored: dict[str, Any] | None = None
            for t_sec in tailored_sections:
                if isinstance(t_sec, dict) and str(t_sec.get("id") or t_sec.get("type")) == sec_id:
                    matching_tailored = t_sec
                    break

            if not matching_tailored:
                fallback_sec = copy.deepcopy(base_sec)
                if sec_type in SECTION_DEFAULT_TITLES:
                    fallback_sec["title"] = _localize_section_title(
                        fallback_sec.get("title"), sec_type, target_language
                    )
                sanitized_sections.append(fallback_sec)
                continue

            if sec_type in ("summary", "clause"):
                sanitized_sections.append(
                    _ground_summary_or_clause(
                        base_sec, matching_tailored, sec_type, company, target_language
                    )
                )
            elif sec_type == "skills":
                sanitized_sections.append(
                    _ground_skills(base_sec, matching_tailored, target_language)
                )
            elif sec_type == "experience":
                sanitized_sections.append(
                    _ground_experience(base_sec, matching_tailored, company, target_language)
                )
            elif sec_type == "projects":
                sanitized_sections.append(
                    _ground_projects(
                        base_sec,
                        matching_tailored,
                        target_language,
                        custom_instructions=custom_instructions,
                    )
                )
            elif sec_type == "education":
                sanitized_sections.append(
                    _ground_education(base_sec, matching_tailored, target_language)
                )
            elif sec_type == "certificates":
                sanitized_sections.append(
                    _ground_certificates(base_sec, matching_tailored, target_language)
                )
            elif sec_type == "languages":
                sanitized_sections.append(
                    _ground_languages(base_sec, matching_tailored, target_language)
                )
            elif sec_type in ("trainings", "achievements"):
                sanitized_sections.append(
                    _ground_trainings_or_achievements(
                        base_sec, matching_tailored, sec_type, target_language
                    )
                )
            elif sec_type == "interests":
                sanitized_sections.append(
                    _ground_interests(base_sec, matching_tailored, target_language)
                )
            else:
                sanitized_sections.append(
                    _ground_custom(base_sec, matching_tailored, target_language)
                )

        return sanitized_sections

    def _resolve_effective_timeout(
        self,
        request: CVGenerateRequest,
        tasks_cfg: AITasksConfig,
        provider: str | None,
    ) -> float:
        """Compute effective LLM request timeout based on thinking configuration."""
        cv_gen_cfg = tasks_cfg.cv_generation
        if request.enable_thinking is not None:
            thinking_enabled = bool(request.enable_thinking)
        elif provider in ("local", "ollama"):
            thinking_enabled = cv_gen_cfg.local_model.enable_thinking
        elif provider in ("api", "gemini", "openai"):
            thinking_enabled = cv_gen_cfg.cloud_model.enable_thinking
        elif cv_gen_cfg.routing_mode == "local":
            thinking_enabled = cv_gen_cfg.local_model.enable_thinking
        elif cv_gen_cfg.routing_mode == "cloud":
            thinking_enabled = cv_gen_cfg.cloud_model.enable_thinking
        else:
            thinking_enabled = (
                cv_gen_cfg.local_model.enable_thinking or cv_gen_cfg.cloud_model.enable_thinking
            )
        return 300.0 if thinking_enabled else 180.0

    async def generate_tailored_cv(
        self,
        request: CVGenerateRequest,
        db: AsyncSession,
    ) -> CVVersion:
        """Synthesize job-tailored CV version from preset or candidate profile and persist it."""
        # 1. Fetch Target Job Offer
        stmt_job = select(JobOffer).where(JobOffer.id == request.job_offer_id)
        res_job = await db.execute(stmt_job)
        job = res_job.scalar_one_or_none()
        if not job:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Job offer with ID '{request.job_offer_id}' not found",
            )

        # 2. Resolve baseline from Preset or Knowledge Base
        baseline_payload, full_name, contact_info = await self._resolve_baseline(request, db)
        active_sections: list[dict[str, Any]] = baseline_payload.get("sections", [])
        if not active_sections or all(
            (s.get("type") or s.get("id")) == "pagebreak" for s in active_sections
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Wybierz co najmniej jedną niepustą sekcję CV do wygenerowania.",
            )

        # 3. Partition active sections into AI-eligible vs raw/pagebreak
        section_mode_map = _build_section_mode_map(request.sections)
        ai_sections: list[dict[str, Any]] = []
        for sec in active_sections:
            sec_id = str(sec.get("id") or sec.get("type") or "")
            sec_type = str(sec.get("type") or sec_id)
            if sec_type == "pagebreak" or section_mode_map.get(sec_id, "ai") != "ai":
                continue
            if request.tailoring_mode == "targeted_summary_keywords" and sec_type not in (
                "summary",
                "skills",
                "clause",
            ):
                continue
            ai_sections.append(copy.deepcopy(sec))

        ai_section_ids = [str(s.get("id") or s.get("type") or "") for s in ai_sections]

        # 4. Load task settings and custom system prompt from AppSettings
        from app.schemas.settings import AITasksConfig

        stmt_settings = select(AppSettings).where(AppSettings.id == 1)
        res_settings = await db.execute(stmt_settings)
        app_setting = res_settings.scalar_one_or_none()
        tasks_cfg = (
            AITasksConfig.model_validate(app_setting.tasks_config)
            if app_setting and app_setting.tasks_config
            else AITasksConfig()
        )
        custom_system_prompt = tasks_cfg.cv_generation.system_prompt

        company = job.company_name or "Target Company"
        role = job.role_title or "Target Role"
        provider = request.llm_provider if request.llm_provider != "default" else None
        effective_timeout = self._resolve_effective_timeout(request, tasks_cfg, provider)

        deterministic_fallback = self._apply_deterministic_tailoring(
            baseline_payload,
            job,
            request.tailoring_mode,
            section_mode_map=section_mode_map,
        )

        # 5. Invoke LLM when AI sections are present, with resilient deterministic fallback
        used_fallback = False
        tailored_data: dict[str, Any]

        if ai_sections:
            system_prompt = build_cv_generation_system_prompt(
                custom_system_prompt,
                target_language=request.language,
                ai_section_ids=ai_section_ids,
                tailoring_mode=request.tailoring_mode,
            )
            user_prompt = build_cv_generation_user_prompt(
                role=role,
                company=company,
                target_language=request.language,
                structured_data=(
                    job.structured_data if isinstance(job.structured_data, dict) else None
                ),
                raw_payload=job.raw_payload if isinstance(job.raw_payload, dict) else None,
                baseline_sections=active_sections,
                ai_sections=ai_sections,
                custom_instructions=request.custom_instructions,
                tailoring_mode=request.tailoring_mode,
            )
            try:
                llm_res = await llm_client.generate_json(
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    fallback_data=None,
                    provider=provider,
                    model=request.llm_model,
                    enable_thinking=request.enable_thinking,
                    timeout=effective_timeout,
                    api_key=request.api_key,
                    task="cv_generation",
                    response_schema=CVTailoredLLMOutput.model_json_schema(),
                )
                if not isinstance(llm_res, dict) or not isinstance(llm_res.get("sections"), list):
                    logger.warning(
                        "LLM CV generation returned invalid payload for job %s; using fallback",
                        job.id,
                    )
                    used_fallback = True
                    tailored_data = copy.deepcopy(deterministic_fallback)
                else:
                    tailored_data = copy.deepcopy(llm_res)
            except Exception as llm_err:
                logger.warning(
                    "LLM CV generation failed for job %s, using deterministic fallback: %s",
                    job.id,
                    llm_err,
                )
                used_fallback = True
                tailored_data = copy.deepcopy(deterministic_fallback)
        else:
            tailored_data = copy.deepcopy(deterministic_fallback)

        # 6. Programmatic Grounding Guardrail & pre-commit Pydantic validation
        tailored_data["sections"] = self._sanitize_and_ground_tailored_sections(
            active_sections,
            tailored_data.get("sections", []),
            job,
            request.tailoring_mode,
            section_mode_map=section_mode_map,
            target_language=request.language,
            custom_instructions=request.custom_instructions,
        )

        llm_job_title = tailored_data.get("job_title")
        if not used_fallback and isinstance(llm_job_title, str) and llm_job_title.strip():
            resolved_job_title = llm_job_title.strip()
        else:
            resolved_job_title = baseline_payload.get("job_title") or job.role_title

        tailored_data["full_name"] = full_name
        tailored_data["job_title"] = resolved_job_title
        tailored_data["contact_info"] = contact_info
        tailored_data["language"] = request.language
        if "styling" in baseline_payload:
            tailored_data["styling"] = baseline_payload["styling"]

        try:
            validated_layout = CVLayoutSchema.model_validate(tailored_data)
        except ValidationError as val_err:
            logger.warning(
                "Tailored CV layout failed Pydantic validation for job %s, "
                "reverting to fallback: %s",
                job.id,
                val_err,
            )
            used_fallback = True
            fallback_copy = copy.deepcopy(deterministic_fallback)
            fallback_copy["sections"] = self._sanitize_and_ground_tailored_sections(
                active_sections,
                fallback_copy.get("sections", []),
                job,
                request.tailoring_mode,
                section_mode_map=section_mode_map,
                target_language=request.language,
                custom_instructions=request.custom_instructions,
            )
            fallback_copy["full_name"] = full_name
            fallback_copy["job_title"] = baseline_payload.get("job_title") or job.role_title
            fallback_copy["contact_info"] = contact_info
            fallback_copy["language"] = request.language
            if "styling" in baseline_payload:
                fallback_copy["styling"] = baseline_payload["styling"]
            validated_layout = CVLayoutSchema.model_validate(fallback_copy)

        layout_dump = validated_layout.model_dump(mode="json")

        # 7. Race-safe versioning: lock parent JobOffer row before computing max version
        await db.execute(select(JobOffer).where(JobOffer.id == job.id).with_for_update())
        stmt_ver = select(func.coalesce(func.max(CVVersion.version_number), 0)).where(
            CVVersion.job_offer_id == job.id
        )
        max_ver = (await db.execute(stmt_ver)).scalar_one()
        next_ver = max_ver + 1

        await db.execute(
            update(CVVersion).where(CVVersion.job_offer_id == job.id).values(is_active=False)
        )

        # 8. Commit new CV version
        mode_label = (
            "celowane podsumowanie i słowa kluczowe"
            if request.tailoring_mode == "targeted_summary_keywords"
            else "pełne dopasowanie"
        )
        summary_parts = [
            f"Wygenerowano v{next_ver} z presetu ({mode_label})"
            if request.preset_id
            else f"Wygenerowano v{next_ver} ({mode_label})"
        ]
        if request.custom_instructions:
            snippet = request.custom_instructions.strip()
            if len(snippet) > 80:
                snippet = snippet[:77].rstrip() + "..."
            summary_parts.append(f'Instrukcja: "{snippet}"')
        if used_fallback:
            summary_parts.append("[Tryb awaryjny — bez AI]")
        change_summary = " | ".join(summary_parts)

        cv_version = CVVersion(
            job_offer_id=job.id,
            parent_preset_id=request.preset_id,
            version_number=next_ver,
            is_active=True,
            language=request.language,
            layout_schema=layout_dump,
            change_summary=change_summary,
        )

        db.add(cv_version)
        await db.commit()
        await db.refresh(cv_version)

        logger.info(
            "Synthesized CV version %d for job %s (preset: %s, fallback: %s)",
            cv_version.version_number,
            job.id,
            request.preset_id,
            used_fallback,
        )
        return cv_version

    async def refine_block(
        self,
        cv_version_id: UUID,
        block_id: str,
        instruction: str,
        db: AsyncSession,
        current_block: CandidateSectionBlock | None = None,
        llm_provider: str = "default",
        llm_model: str | None = None,
        enable_thinking: bool = True,
    ) -> tuple[dict[str, Any], CVVersion]:
        """Use LLM to refine an individual block in a CV version with full context and persist."""
        stmt = select(CVVersion).where(CVVersion.id == cv_version_id)
        result = await db.execute(stmt)
        cv_version = result.scalar_one_or_none()
        if not cv_version:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"CV Version with ID '{cv_version_id}' not found",
            )

        job: JobOffer | None = None
        if cv_version.job_offer_id:
            stmt_job = select(JobOffer).where(JobOffer.id == cv_version.job_offer_id)
            res_job = await db.execute(stmt_job)
            job = res_job.scalar_one_or_none()

        stmt_cand = select(CandidateProfile).limit(1)
        res_cand = await db.execute(stmt_cand)
        candidate = res_cand.scalar_one_or_none()

        job_role = (job.role_title if job else None) or "Target Role"
        job_company = (job.company_name if job else None) or "Target Company"
        job_structured = job.structured_data if job and job.structured_data else {}
        raw_desc = (
            str(job.raw_payload.get("description_text") or "")
            if job and isinstance(job.raw_payload, dict)
            else ""
        )
        job_desc = prepare_description_for_llm(raw_desc, max_chars=1500)

        cand_name = (candidate.full_name if candidate else None) or "Candidate"
        cand_sections = candidate.sections if candidate and candidate.sections else []

        if isinstance(cv_version.layout_schema, dict):
            layout = copy.deepcopy(cv_version.layout_schema)
        elif isinstance(cv_version.layout_schema, list):
            layout = {"sections": copy.deepcopy(cv_version.layout_schema)}
        else:
            layout = {"sections": []}

        sections = layout.get("sections", [])
        target_idx = -1
        target_block: dict[str, Any] | None = None

        for idx, sec in enumerate(sections):
            if not isinstance(sec, dict):
                continue
            sec_id = sec.get("id") or sec.get("type")
            if sec_id == block_id:
                target_idx = idx
                target_block = copy.deepcopy(sec)
                break

        if target_block is None and current_block is not None:
            target_block = current_block.model_dump(mode="json")
        elif target_block is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Section block with ID '{block_id}' not found in CV version",
            )

        target_type = str(target_block.get("type") or block_id)
        block_model_cls = _BLOCK_MODEL_MAP.get(target_type, CustomSectionBlock)
        block_schema = block_model_cls.model_json_schema()

        system_prompt = (
            "You are an ATS Resume Editor and Expert Career Strategist. Refine a single resume "
            "section block according to the candidate's instructions, tailored specifically "
            "for the target job offer.\n\n"
            "CRITICAL FACTUAL INTEGRITY & GROUNDING RULES:\n"
            "1. STRICT FACTUAL FIDELITY: The Candidate Knowledge Base is your sole source of truth "
            "(ground truth). NEVER invent fake companies, fake job titles, fake dates, "
            "fake projects, or technical skills not possessed by the candidate.\n"
            "2. DO NOT HALLUCINATE: Never attribute work at the target hiring company to the "
            "candidate's past history unless explicitly in their knowledge base.\n"
            "3. STRATEGIC ATS TAILORING: Emphasize genuine candidate skills, achievements, and "
            "keywords that match the job requirements (must-have, nice-to-have, tech stack).\n"
            "4. SCHEMA INTEGRITY: Maintain the exact JSON structure and fields of the target block "
            "(id, type, title, and its internal fields like items, content, etc.).\n"
            "5. Return ONLY a valid JSON object representing the refined section block."
        )

        job_structured_json = json.dumps(job_structured, ensure_ascii=False, indent=2)
        cand_sections_json = json.dumps(cand_sections, ensure_ascii=False, indent=2)
        target_block_json = json.dumps(target_block, ensure_ascii=False, indent=2)

        user_prompt = (
            "=== TARGET JOB OFFER ===\n"
            f"Role: {job_role}\n"
            f"Company: {job_company}\n"
            f"Structured Requirements:\n{job_structured_json}\n"
            f"Description Excerpt:\n{job_desc}\n\n"
            "=== CANDIDATE KNOWLEDGE BASE (GROUND TRUTH) ===\n"
            f"Candidate: {cand_name}\n"
            f"Sections & Profile:\n{cand_sections_json}\n\n"
            "=== CURRENT CV SECTION BLOCK TO REFINE ===\n"
            f"{target_block_json}\n\n"
            "=== CANDIDATE INSTRUCTION ===\n"
            f"{instruction}\n\n"
            "Refine the above section block JSON following all factual grounding rules."
        )

        fallback_block = copy.deepcopy(target_block)
        if "content" in fallback_block and isinstance(fallback_block["content"], str):
            fallback_block["content"] = f"{fallback_block['content'].rstrip('. ')}. ({instruction})"

        provider = llm_provider if llm_provider != "default" else None

        try:
            refined = await llm_client.generate_json(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                fallback_data=fallback_block,
                provider=provider,
                model=llm_model,
                enable_thinking=enable_thinking,
                timeout=60.0,
                task="cv_refinement",
                response_schema=block_schema,
            )
        except Exception as e:
            logger.warning("LLM block refinement failed, falling back to deterministic: %s", e)
            refined = fallback_block

        if not isinstance(refined, dict) or ("type" not in refined and "id" not in refined):
            refined = copy.deepcopy(fallback_block)

        if "id" not in refined:
            refined["id"] = block_id
        if "type" not in refined and "type" in target_block:
            refined["type"] = target_block["type"]

        block_adapter = TypeAdapter(CandidateSectionBlock)
        try:
            validated_block = block_adapter.validate_python(refined)
            refined_dict = validated_block.model_dump(mode="json")
        except ValidationError as val_err:
            logger.warning(
                "Refined block '%s' failed Pydantic validation, using fallback: %s",
                block_id,
                val_err,
            )
            validated_fallback = block_adapter.validate_python(fallback_block)
            refined_dict = validated_fallback.model_dump(mode="json")

        if target_idx >= 0:
            sections[target_idx] = refined_dict
            layout["sections"] = sections
            cv_version.layout_schema = layout
            cv_version.change_summary = f"Refined block '{block_id}'"
            flag_modified(cv_version, "layout_schema")
            await db.commit()
            await db.refresh(cv_version)

        return refined_dict, cv_version


cv_generator = CVGeneratorService()
