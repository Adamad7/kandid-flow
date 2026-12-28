"""Service handling AI resume synthesis, archetype baseline resolution, and versioning."""

from __future__ import annotations

import base64
import copy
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
    build_strict_llm_schema,
)
from app.schemas.cv import (
    CVGenerateRequest,
    CVLayoutSchema,
    CVRefineTurn,
    CVSectionFallbackReason,
    CVSectionFallbackWarning,
    CVVisualAuditLLMOutput,
    CVVisualAuditRequest,
    CVVisualAuditResponse,
)
from app.services.cv_prompts import (
    SECTION_DEFAULT_TITLES,
    build_block_refinement_prompts,
    build_cv_generation_system_prompt,
    build_cv_generation_user_prompt,
    build_page_compression_prompts,
    build_visual_audit_prompts,
)
from app.services.heuristic_job_parser import prepare_description_for_llm
from app.services.llm_client import llm_client
from app.services.typst_compiler import typst_compiler

if TYPE_CHECKING:
    from app.schemas.settings import AITasksConfig

logger = logging.getLogger(__name__)

DEFAULT_MAX_PROJECTS_WITH_EXPERIENCE = 3
DEFAULT_MAX_PROJECTS_WITHOUT_EXPERIENCE = 4
FALLBACK_PROJECT_DESC_MAX_CHARS = 550
PROJECT_DESC_HARD_MAX_CHARS = FALLBACK_PROJECT_DESC_MAX_CHARS
PROJECT_MAX_TECHNOLOGIES = 6

_NON_SENTENCE_END_ABBREVIATIONS: frozenset[str] = frozenset(
    {
        "m.in",
        "np",
        "tzw",
        "ok",
        "itd",
        "itp",
        "tj",
        "tzn",
        "dr",
        "hab",
        "inż",
        "mgr",
        "prof",
        "ul",
        "al",
        "nr",
        "r",
        "w",
        "s",
        "str",
        "tys",
        "mln",
        "mld",
        "godz",
        "min",
        "sek",
        "e.g",
        "i.e",
        "etc",
        "vs",
        "approx",
        "fig",
        "no",
        "inc",
        "ltd",
        "corp",
    }
)

_PROJECT_COUNT_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"(?:wybierz|maksymalnie|maks\.?|max\.?|tylko|poka[żz]|do|uwzgl[ęe]dnij|zostaw|"
        r"ogranicz\s+do|co\s+najwy[żz]ej|select|choose|pick|top|max(?:imum)?|only|"
        r"up\s+to|show|include|keep|limit(?:\s+to)?)\s+(\d+)\s+"
        r"(?:najlepsz\w+\s+|najwa[żz]niejsz\w+\s+|kluczow\w+\s+|most\s+relevant\s+|"
        r"relevant\s+|top\s+|key\s+)?projekt(?:y|[óo]w)?\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:select|choose|pick|top|max(?:imum)?|only|up\s+to|show|include|keep|"
        r"limit(?:\s+to)?)\s+(\d+)\s+(?:most\s+relevant\s+|relevant\s+|top\s+|key\s+)?projects?\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"(?:liczba\s+)?(?:projekt(?:y|[óo]w)?|projects?)\s*[:=]\s*(\d+)\b",
        re.IGNORECASE,
    ),
)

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


_JOB_TITLE_NOISE_PARENS_RE = re.compile(
    r"\s*[\(\[]\s*(?:"
    r"(?:f|m|k|w|d|x)\s*/\s*(?:f|m|k|w|d|x)(?:\s*/\s*(?:f|m|k|w|d|x))?"
    r"|all\s+genders?"
    r"|she\s*/\s*he(?:\s*/\s*they)?"
    r"|(?:100%\s*|fully\s+)?remote|zdalnie|praca\s+zdalna"
    r"|hybrid|hybryda|hybrydowo|on[-\s]?site|stacjonarnie"
    r"|b2b|uop|uz|b2b\s*/\s*uop|uop\s*/\s*b2b"
    r"|full[-\s]?time|part[-\s]?time"
    r")(?:\s*[,/|&]\s*(?:"
    r"(?:f|m|k|w|d|x)\s*/\s*(?:f|m|k|w|d|x)(?:\s*/\s*(?:f|m|k|w|d|x))?"
    r"|all\s+genders?"
    r"|(?:100%\s*|fully\s+)?remote|zdalnie|praca\s+zdalna"
    r"|hybrid|hybryda|hybrydowo|on[-\s]?site|stacjonarnie"
    r"|b2b|uop|uz|full[-\s]?time|part[-\s]?time"
    r"))*\s*[\)\]]",
    re.IGNORECASE,
)

_JOB_TITLE_TRAILING_NOISE_RE = re.compile(
    r"(?:\s*(?:[-–—|/,]|\s+)\s*(?:"
    r"(?:f|m|k|w|d|x)\s*/\s*(?:f|m|k|w|d|x)(?:\s*/\s*(?:f|m|k|w|d|x))?"
    r"|all\s+genders?"
    r"|(?:100%\s*|fully\s+)?remote|zdalnie|praca\s+zdalna"
    r"|hybrid|hybryda|hybrydowo|on[-\s]?site|stacjonarnie"
    r"|b2b\s*/\s*uop|uop\s*/\s*b2b|b2b|uop"
    r"|full[-\s]?time|part[-\s]?time"
    r"))+\s*$",
    re.IGNORECASE,
)


def _clean_job_title(raw_title: str | None) -> str | None:
    """Strip recruitment noise tags (f/m/x, Remote, B2B, etc.) while keeping the core role."""
    if not raw_title or not isinstance(raw_title, str):
        return None
    original = re.sub(r"\s+", " ", raw_title).strip()
    if not original:
        return None

    cleaned = original
    for _ in range(3):
        next_val = _JOB_TITLE_NOISE_PARENS_RE.sub("", cleaned)
        next_val = _JOB_TITLE_TRAILING_NOISE_RE.sub("", next_val)
        next_val = re.sub(r"\s+", " ", next_val).strip(" -–—|/,:")
        if next_val == cleaned:
            break
        cleaned = next_val

    return cleaned or original


def _is_project_pinned(project: dict[str, Any], custom_instructions: str | None) -> bool:
    """Return True when a project's name (>= 3 chars) is explicitly mentioned in instructions."""
    if not custom_instructions or not custom_instructions.strip():
        return False
    project_name = str(project.get("name") or "").strip()
    if len(project_name) < 3:
        return False
    return project_name.lower() in custom_instructions.lower()


def _is_project_flagship(project: dict[str, Any]) -> bool:
    """Return True when the candidate explicitly marked a project as flagship."""
    return bool(project.get("is_flagship"))


def _select_hybrid_projects(
    candidates: list[dict[str, Any]],
    *,
    max_projects: int | None,
    high_keywords: list[str],
    medium_keywords: list[str],
    job_context_lower: str,
    custom_instructions: str | None,
    preserve_order_bonus: bool = False,
) -> list[dict[str, Any]]:
    """Select top job-relevant projects while protecting 1 flagship slot when budget allows."""
    if not candidates:
        return []

    limit = max_projects if max_projects is not None else len(candidates)
    if limit <= 0:
        return []

    pinned_items = [item for item in candidates if _is_project_pinned(item, custom_instructions)]
    kept_pinned = pinned_items[:limit]
    remaining_slots = max(0, limit - len(kept_pinned))
    if remaining_slots == 0:
        return kept_pinned

    non_pinned_indexed = [
        (idx, item)
        for idx, item in enumerate(candidates)
        if not _is_project_pinned(item, custom_instructions)
    ]
    ranked = sorted(
        non_pinned_indexed,
        key=lambda pair: (
            _score_project_relevance(
                pair[1],
                high_keywords,
                medium_keywords,
                job_context_lower,
                custom_instructions,
            )
            + (max(0.0, 2.0 - pair[0] * 0.25) if preserve_order_bonus else 0.0)
        ),
        reverse=True,
    )

    top_slice = [item for _, item in ranked[:remaining_slots]]
    has_flagship_selected = any(_is_project_flagship(p) for p in kept_pinned) or any(
        _is_project_flagship(p) for p in top_slice
    )

    if remaining_slots >= 2 and not has_flagship_selected:
        best_flagship = next(
            (item for _, item in ranked[remaining_slots:] if _is_project_flagship(item)),
            None,
        )
        if best_flagship is not None:
            top_slice = top_slice[: remaining_slots - 1] + [best_flagship]

    return kept_pinned + top_slice


def _resolve_project_budget(
    active_sections: list[dict[str, Any]],
    base_projects: list[dict[str, Any]],
    custom_instructions: str | None,
) -> int:
    """Determine maximum number of projects to include based on profile and instructions."""
    explicit_count: int | None = None
    if custom_instructions and custom_instructions.strip():
        for pattern in _PROJECT_COUNT_PATTERNS:
            match = pattern.search(custom_instructions)
            if match:
                explicit_count = max(1, min(8, int(match.group(1))))
                break

    if explicit_count is not None:
        budget = explicit_count
    else:
        has_experience = any(
            isinstance(sec, dict)
            and str(sec.get("type") or sec.get("id") or "") == "experience"
            and any(isinstance(item, dict) for item in (sec.get("items") or []))
            for sec in active_sections
        )
        budget = (
            DEFAULT_MAX_PROJECTS_WITH_EXPERIENCE
            if has_experience
            else DEFAULT_MAX_PROJECTS_WITHOUT_EXPERIENCE
        )

    pinned_names = {
        str(proj.get("name") or "").strip().lower()
        for proj in base_projects
        if isinstance(proj, dict) and _is_project_pinned(proj, custom_instructions)
    }
    budget = max(budget, len(pinned_names))
    if base_projects:
        budget = min(budget, max(1, len(base_projects)))
    return budget


def _extract_weighted_job_signals(job: JobOffer | None) -> tuple[list[str], list[str], str]:
    """Extract tiered lowercase job keywords and context excerpt for project relevance scoring."""
    if job is None:
        return ([], [], "")

    structured = job.structured_data if isinstance(job.structured_data, dict) else {}
    raw = job.raw_payload if isinstance(job.raw_payload, dict) else {}

    high_raw: list[str] = []
    for key in ("tech_stack", "must_have"):
        val = structured.get(key)
        if isinstance(val, list):
            high_raw.extend(str(item).strip() for item in val if str(item).strip())
    if not high_raw:
        for key in ("tech_stack_raw", "must_have_raw"):
            val = raw.get(key)
            if isinstance(val, list):
                high_raw.extend(str(item).strip() for item in val if str(item).strip())

    medium_raw: list[str] = []
    nice_val = structured.get("nice_to_have")
    if isinstance(nice_val, list):
        medium_raw.extend(str(item).strip() for item in nice_val if str(item).strip())
    if not medium_raw:
        for key in ("nice_to_have_raw", "requirements_raw"):
            val = raw.get(key)
            if isinstance(val, list):
                medium_raw.extend(str(item).strip() for item in val if str(item).strip())

    high_keywords: list[str] = []
    seen_high: set[str] = set()
    for kw in high_raw:
        low = kw.lower()
        if low and low not in seen_high:
            seen_high.add(low)
            high_keywords.append(low)

    medium_keywords: list[str] = []
    seen_med: set[str] = set()
    for kw in medium_raw:
        low = kw.lower()
        if low and low not in seen_high and low not in seen_med:
            seen_med.add(low)
            medium_keywords.append(low)

    role_title = str(job.role_title or "").strip()
    role_summary = str(structured.get("role_summary") or "").strip()
    raw_desc = str(raw.get("description_text") or "")
    desc_excerpt = prepare_description_for_llm(raw_desc, max_chars=1500)
    job_context_lower = " ".join(
        part for part in (role_title, role_summary, desc_excerpt) if part
    ).lower()

    return (high_keywords, medium_keywords, job_context_lower)


def _score_project_relevance(
    project: dict[str, Any],
    high_keywords: list[str],
    medium_keywords: list[str],
    job_context_lower: str,
    custom_instructions: str | None,
) -> float:
    """Score project relevance to target job using set-based unique keyword matching."""
    score = 0.0
    if _is_project_pinned(project, custom_instructions):
        score += 1000.0

    seen_tech: set[str] = set()
    for raw_t in project.get("technologies") or []:
        if not isinstance(raw_t, str | int | float):
            continue
        tech = str(raw_t).strip()
        tech_low = tech.lower()
        if not tech_low or tech_low in seen_tech:
            continue
        seen_tech.add(tech_low)
        if high_keywords and _skill_matches_job(tech, high_keywords):
            score += 6.0
        elif medium_keywords and _skill_matches_job(tech, medium_keywords):
            score += 3.0
        elif (
            len(tech_low) >= 2
            and job_context_lower
            and re.search(
                rf"(?<![A-Za-z0-9_]){re.escape(tech_low)}(?![A-Za-z0-9_])",
                job_context_lower,
            )
        ):
            score += 1.5

    text_blob = " ".join(
        str(project.get(field) or "").strip() for field in ("name", "role", "description")
    ).lower()
    if text_blob:
        high_matches = 0
        for kw in high_keywords:
            if len(kw) < 2:
                continue
            if re.search(rf"(?<![A-Za-z0-9_]){re.escape(kw)}(?![A-Za-z0-9_])", text_blob):
                high_matches += 1
                if high_matches >= 5:
                    break
        score += high_matches * 3.0

        med_matches = 0
        for kw in medium_keywords:
            if len(kw) < 2:
                continue
            if re.search(rf"(?<![A-Za-z0-9_]){re.escape(kw)}(?![A-Za-z0-9_])", text_blob):
                med_matches += 1
                if med_matches >= 4:
                    break
        score += med_matches * 1.5

    return score


def _split_sentences_safely(text: str) -> list[str]:
    """Split text into sentences without breaking on abbreviations or unclosed parentheses."""
    sentences: list[str] = []
    paren_depth = 0
    bracket_depth = 0
    start = 0
    n = len(text)

    for idx, ch in enumerate(text):
        if ch == "(":
            paren_depth += 1
        elif ch == ")" and paren_depth > 0:
            paren_depth -= 1
        elif ch == "[":
            bracket_depth += 1
        elif ch == "]" and bracket_depth > 0:
            bracket_depth -= 1
        elif ch in ".!?" and paren_depth == 0 and bracket_depth == 0:
            next_idx = idx + 1
            if next_idx < n and text[next_idx].isspace():
                if ch == ".":
                    token_match = re.search(
                        r"([A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+(?:\.[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+)*)$",
                        text[start:idx],
                    )
                    if (
                        token_match
                        and token_match.group(1).lower() in _NON_SENTENCE_END_ABBREVIATIONS
                    ):
                        continue
                chunk = text[start:next_idx].strip()
                if chunk:
                    sentences.append(chunk)
                start = next_idx
                while start < n and text[start].isspace():
                    start += 1

    tail = text[start:].strip()
    if tail:
        sentences.append(tail)
    return sentences


def _condense_project_description(
    text: str,
    *,
    max_chars: int = FALLBACK_PROJECT_DESC_MAX_CHARS,
) -> str:
    """Condense raw fallback baseline essays cleanly without splitting abbreviations or parens."""
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    if len(cleaned) <= max_chars:
        return cleaned

    sentences = _split_sentences_safely(cleaned)
    selected: list[str] = []
    for sent in sentences[:3]:
        candidate = f"{' '.join(selected)} {sent}".strip() if selected else sent
        if len(candidate) <= max_chars:
            selected.append(sent)
        else:
            break
    if selected:
        return " ".join(selected)

    limit = max(1, max_chars - 1)
    prefix = cleaned[:limit]
    if limit < len(cleaned) and cleaned[limit].isspace():
        truncated = prefix.rstrip(" ,;:")
    else:
        min_keep = max_chars // 2
        best_cut = max(prefix.rfind(";"), prefix.rfind(","), prefix.rfind(" "))
        if best_cut >= min_keep or best_cut > 0:
            truncated = prefix[:best_cut].rstrip(" ,;:")
        else:
            truncated = prefix.rstrip(" ,;:")

    # Strip any trailing unclosed parenthesis/bracket fragment so output never ends mid-clause
    for open_ch, close_ch in (("(", ")"), ("[", "]")):
        last_open = truncated.rfind(open_ch)
        if last_open != -1 and truncated.rfind(close_ch) < last_open:
            before_open = truncated[:last_open].rstrip(" ,;:-–—")
            if before_open:
                truncated = before_open

    if not truncated:
        truncated = prefix.rstrip()
    return f"{truncated}…"


def _ground_project_technologies(
    base_item: dict[str, Any],
    llm_tech: Any,
    high_keywords: list[str],
    medium_keywords: list[str],
) -> list[str]:
    """Validate project technologies against baseline evidence, prioritize job matches, and cap."""
    base_tech_clean: list[str] = []
    base_tech_map: dict[str, str] = {}
    seen_base: set[str] = set()
    for raw_t in base_item.get("technologies") or []:
        if not isinstance(raw_t, str | int | float):
            continue
        cleaned = str(raw_t).strip()
        low = cleaned.lower()
        if cleaned and low not in seen_base:
            seen_base.add(low)
            base_tech_clean.append(cleaned)
            base_tech_map[low] = cleaned

    evidence_text = f"{base_item.get('name') or ''} {base_item.get('description') or ''}".lower()

    grounded: list[str] = []
    seen_grounded: set[str] = set()
    if isinstance(llm_tech, list):
        for raw_t in llm_tech:
            if not isinstance(raw_t, str | int | float):
                continue
            cand = str(raw_t).strip()
            cand_low = cand.lower()
            if not cand or cand_low in seen_grounded:
                continue
            if cand_low in base_tech_map:
                seen_grounded.add(cand_low)
                grounded.append(base_tech_map[cand_low])
            elif len(cand_low) >= 2 and re.search(
                rf"(?<![A-Za-z0-9_]){re.escape(cand_low)}(?![A-Za-z0-9_])",
                evidence_text,
            ):
                seen_grounded.add(cand_low)
                grounded.append(cand)

    if not grounded:
        grounded = list(base_tech_clean)

    def _tech_tier(tech: str) -> int:
        if high_keywords and _skill_matches_job(tech, high_keywords):
            return 0
        if medium_keywords and _skill_matches_job(tech, medium_keywords):
            return 1
        return 2

    grounded.sort(key=_tech_tier)
    return grounded[:PROJECT_MAX_TECHNOLOGIES]


def _sanitize_summary_text(text: str) -> str:
    """Remove em-dashes and en-dashes from summary prose without harming punctuation."""
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    if not cleaned:
        return cleaned

    # Numeric or short alphanumeric ranges (e.g. "2–3", "2021–2026", "B2–C1") -> ASCII hyphen
    cleaned = re.sub(r"(?<=[0-9A-Za-z])[\u2013\u2014](?=[0-9A-Za-z])", "-", cleaned)

    # Leading long dashes -> strip
    cleaned = re.sub(r"^[\u2013\u2014]+\s*", "", cleaned)

    # Long dashes immediately after punctuation -> single space
    cleaned = re.sub(r"([.,;:!?])\s*[\u2013\u2014]+\s*", r"\1 ", cleaned)

    # Remaining long dashes used as parenthetical / clause pauses -> comma + space
    cleaned = re.sub(r"\s*[\u2013\u2014]+\s*", ", ", cleaned)

    # Clean accidental doubled punctuation or stray spaces before punctuation
    cleaned = re.sub(r"\s+([.,;:!?])", r"\1", cleaned)
    cleaned = re.sub(r"([.,;:])\s*,", r"\1", cleaned)
    cleaned = re.sub(r",{2,}", ",", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned


def _build_section_fallback_warning(
    sec_id: str,
    sec_title: str,
    reason: CVSectionFallbackReason,
    source_label: str = "bazy wiedzy",
) -> CVSectionFallbackWarning:
    """Create a structured Polish user-facing warning for a section filled from baseline."""
    display_title = sec_title.strip() or sec_id
    if reason == "llm_error":
        message = (
            f"Model AI nie zwrócił odpowiedzi dla sekcji „{display_title}”. "
            f"W zastępstwie użyto danych z {source_label}."
        )
    elif reason == "validation_error":
        message = (
            f"Wygenerowana struktura sekcji „{display_title}” nie przeszła walidacji. "
            f"W zastępstwie użyto danych z {source_label}."
        )
    elif reason == "missing_from_llm":
        message = (
            f"Model AI pominął sekcję „{display_title}” w odpowiedzi. "
            f"W zastępstwie użyto danych z {source_label}."
        )
    else:
        message = (
            f"Model AI zwrócił pustą lub niepoprawną treść dla sekcji „{display_title}”. "
            f"W zastępstwie użyto danych z {source_label}."
        )
    return CVSectionFallbackWarning(
        section_id=sec_id,
        section_title=display_title,
        reason=reason,
        message=message,
    )


def _match_baseline_item_index(
    cand_text: str,
    base_items: list[dict[str, Any]],
    key_field: str,
    used_indices: set[int],
) -> int | None:
    """Match an AI-returned list entry to an unused baseline item by exact or token overlap."""
    cand_lower = cand_text.strip().lower()
    if not cand_lower:
        return None

    # Pass 1: exact case-insensitive match
    for b_idx, base_item in enumerate(base_items):
        if b_idx in used_indices:
            continue
        if str(base_item.get(key_field) or "").strip().lower() == cand_lower:
            return b_idx

    # Pass 2: substring or >=50% alphanumeric token overlap
    if len(cand_lower) >= 3:
        cand_tokens = set(re.findall(r"[a-z0-9ąćęłńóśźż]{3,}", cand_lower))
        for b_idx, base_item in enumerate(base_items):
            if b_idx in used_indices:
                continue
            base_lower = str(base_item.get(key_field) or "").strip().lower()
            if not base_lower:
                continue
            if (
                len(base_lower) >= 4
                and len(cand_lower) >= 4
                and (cand_lower in base_lower or base_lower in cand_lower)
            ):
                return b_idx
            base_tokens = set(re.findall(r"[a-z0-9ąćęłńóśźż]{3,}", base_lower))
            if cand_tokens and base_tokens:
                overlap = cand_tokens & base_tokens
                threshold = max(1, (min(len(cand_tokens), len(base_tokens)) + 1) // 2)
                if len(overlap) >= threshold:
                    return b_idx

    return None


def _ground_summary_or_clause(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    sec_type: str,
    company: str,
    target_language: str,
    *,
    fallback_flag: list[bool] | None = None,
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
        if fallback_flag is not None:
            fallback_flag.append(True)
        if sec_type == "clause":
            content = _localized_gdpr_clause(company, target_language)
        else:
            base_content = base_sec.get("content") or base_sec.get("text") or ""
            content = base_content.strip() if isinstance(base_content, str) else ""

    if sec_type == "summary" and content:
        content = _sanitize_summary_text(content)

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


def _build_dynamic_cv_generation_schema(
    ai_sections: list[dict[str, Any]],
) -> dict[str, Any]:
    """Build an inlined strict JSON schema restricted solely to active AI section types."""
    seen_types: list[str] = []
    for sec in ai_sections:
        if not isinstance(sec, dict):
            continue
        sec_type = str(sec.get("type") or sec.get("id") or "custom")
        if sec_type not in seen_types:
            seen_types.append(sec_type)

    section_schemas: list[dict[str, Any]] = []
    for sec_type in seen_types:
        model_cls = _BLOCK_MODEL_MAP.get(sec_type, CustomSectionBlock)
        section_schemas.append(build_strict_llm_schema(model_cls))

    if not section_schemas:
        section_schemas.append(build_strict_llm_schema(CustomSectionBlock))

    items_schema: dict[str, Any] = (
        section_schemas[0] if len(section_schemas) == 1 else {"anyOf": section_schemas}
    )

    properties: dict[str, Any] = {
        "job_title": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "sections": {"type": "array", "items": items_schema},
    }
    required: list[str] = ["job_title", "sections"]

    return {
        "type": "object",
        "properties": properties,
        "required": required,
    }


def _collect_candidate_skill_evidence(
    base_sec: dict[str, Any],
    all_baseline_sections: list[dict[str, Any]] | None = None,
) -> tuple[dict[str, str], str]:
    """Collect canonical candidate skill map and lowercased full-profile evidence text."""
    canonical_skills: dict[str, str] = {}
    for item in base_sec.get("items") or []:
        if isinstance(item, dict):
            for raw_sk in item.get("skills") or []:
                if isinstance(raw_sk, str | int | float):
                    cleaned = str(raw_sk).strip()
                    if cleaned:
                        canonical_skills.setdefault(cleaned.lower(), cleaned)
        elif isinstance(item, str) and item.strip():
            cleaned = item.strip()
            canonical_skills.setdefault(cleaned.lower(), cleaned)

    evidence_chunks: list[str] = []
    for sec in all_baseline_sections or [base_sec]:
        if not isinstance(sec, dict):
            continue
        sec_content = sec.get("content")
        if isinstance(sec_content, str) and sec_content.strip():
            evidence_chunks.append(sec_content)
        for item in sec.get("items") or []:
            if isinstance(item, str):
                evidence_chunks.append(item)
            elif isinstance(item, dict):
                for field in (
                    "name",
                    "title",
                    "role",
                    "position",
                    "description",
                    "category",
                    "issuer",
                    "field_of_study",
                ):
                    val = item.get(field)
                    if isinstance(val, str) and val.strip():
                        evidence_chunks.append(val)
                for list_field in ("skills", "technologies", "highlights"):
                    vals = item.get(list_field)
                    if isinstance(vals, list):
                        for entry in vals:
                            if isinstance(entry, str | int | float):
                                text = str(entry).strip()
                                if text:
                                    evidence_chunks.append(text)
                                    if list_field in ("skills", "technologies"):
                                        canonical_skills.setdefault(text.lower(), text)

    return canonical_skills, " ".join(evidence_chunks).lower()


def _is_skill_grounded(
    skill: str,
    canonical_skills: dict[str, str],
    evidence_text_lower: str,
) -> bool:
    """Return True if a skill is directly backed by the candidate's baseline profile."""
    low = skill.strip().lower()
    if not low:
        return False
    if low in canonical_skills:
        return True
    # Check if skill matches a known canonical skill token or appears in profile evidence
    for known_low in canonical_skills:
        if len(low) >= 2 and re.search(
            rf"(?<![A-Za-z0-9_]){re.escape(low)}(?![A-Za-z0-9_])", known_low
        ):
            return True
        if len(known_low) >= 2 and re.search(
            rf"(?<![A-Za-z0-9_]){re.escape(known_low)}(?![A-Za-z0-9_])", low
        ):
            return True
    if len(low) >= 2 and re.search(
        rf"(?<![A-Za-z0-9_]){re.escape(low)}(?![A-Za-z0-9_])",
        evidence_text_lower,
    ):
        return True
    return False


def _ground_skills(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    target_language: str,
    *,
    all_baseline_sections: list[dict[str, Any]] | None = None,
    fallback_flag: list[bool] | None = None,
) -> dict[str, Any]:
    """Normalize, deduplicate, and factually ground skills against candidate profile evidence."""
    raw_items = matching_tailored.get("items")
    normalized_items: list[dict[str, Any]] = []
    default_cat = "Skills" if target_language == "en" else "Umiejętności"

    canonical_skills, evidence_text_lower = _collect_candidate_skill_evidence(
        base_sec, all_baseline_sections
    )
    enforce_grounding = bool(canonical_skills or evidence_text_lower.strip())

    def _filter_skill_list(raw_list: list[str]) -> list[str]:
        clean_skills: list[str] = []
        seen_sk: set[str] = set()
        for sk in raw_list:
            low = sk.lower()
            if low in seen_sk:
                continue
            if enforce_grounding and not _is_skill_grounded(
                sk, canonical_skills, evidence_text_lower
            ):
                continue
            seen_sk.add(low)
            clean_skills.append(canonical_skills.get(low, sk))
        return clean_skills

    if isinstance(raw_items, list) and raw_items:
        if all(isinstance(x, str) for x in raw_items):
            raw_list = [x.strip() for x in raw_items if x.strip()]
            deduped = _filter_skill_list(raw_list)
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
                raw_list_item: list[str]
                if isinstance(raw_sk, str):
                    raw_list_item = [part.strip() for part in raw_sk.split(",") if part.strip()]
                elif isinstance(raw_sk, list):
                    raw_list_item = [
                        str(s).strip()
                        for s in raw_sk
                        if isinstance(s, str | int | float) and str(s).strip()
                    ]
                else:
                    raw_list_item = []

                clean_skills = _filter_skill_list(raw_list_item)
                if clean_skills:
                    normalized_items.append({"category": cat, "skills": clean_skills})

    if not normalized_items:
        base_items = base_sec.get("items") or []
        if base_items and fallback_flag is not None:
            fallback_flag.append(True)
        normalized_items = copy.deepcopy(base_items)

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
    *,
    fallback_flag: list[bool] | None = None,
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

    if base_items and not used_tailored_indices and fallback_flag is not None:
        fallback_flag.append(True)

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
    *,
    custom_instructions: str | None = None,
    job: JobOffer | None = None,
    max_projects: int | None = None,
    fallback_flag: list[bool] | None = None,
) -> dict[str, Any]:
    """Ground selected projects against baseline, enforce pinning, cap, and conciseness."""
    base_items = [x for x in (base_sec.get("items") or []) if isinstance(x, dict)]
    t_items = [x for x in (matching_tailored.get("items") or []) if isinstance(x, dict)]
    high_keywords, medium_keywords, job_context_lower = _extract_weighted_job_signals(job)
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
            base_item = base_items[matched_idx]
            grounded_proj = copy.deepcopy(base_item)

            cand_role = candidate_t.get("role")
            if target_language == "en" and isinstance(cand_role, str) and cand_role.strip():
                grounded_proj["role"] = cand_role.strip()

            cand_desc = candidate_t.get("description")
            if isinstance(cand_desc, str) and cand_desc.strip():
                grounded_proj["description"] = re.sub(r"\s+", " ", cand_desc).strip()
            else:
                grounded_proj["description"] = _condense_project_description(
                    str(grounded_proj.get("description") or "")
                )

            grounded_proj["technologies"] = _ground_project_technologies(
                base_item,
                candidate_t.get("technologies"),
                high_keywords,
                medium_keywords,
            )

            grounded_projects.append(grounded_proj)

    # Pin baseline projects explicitly mentioned in custom_instructions (placed first if omitted)
    if custom_instructions:
        pinned_to_prepend: list[dict[str, Any]] = []
        for b_idx, base_item in enumerate(base_items):
            if (
                _is_project_pinned(base_item, custom_instructions)
                and b_idx not in used_base_indices
            ):
                used_base_indices.add(b_idx)
                pinned_proj = copy.deepcopy(base_item)
                pinned_proj["description"] = _condense_project_description(
                    str(pinned_proj.get("description") or "")
                )
                pinned_proj["technologies"] = _ground_project_technologies(
                    base_item,
                    None,
                    high_keywords,
                    medium_keywords,
                )
                pinned_to_prepend.append(pinned_proj)
        if pinned_to_prepend:
            grounded_projects = pinned_to_prepend + grounded_projects

    if max_projects is not None and len(grounded_projects) > max_projects:
        grounded_projects = _select_hybrid_projects(
            grounded_projects,
            max_projects=max_projects,
            high_keywords=high_keywords,
            medium_keywords=medium_keywords,
            job_context_lower=job_context_lower,
            custom_instructions=custom_instructions,
            preserve_order_bonus=True,
        )

    if not grounded_projects and base_items:
        if fallback_flag is not None:
            fallback_flag.append(True)
        selected_base = _select_hybrid_projects(
            base_items,
            max_projects=max_projects,
            high_keywords=high_keywords,
            medium_keywords=medium_keywords,
            job_context_lower=job_context_lower,
            custom_instructions=custom_instructions,
            preserve_order_bonus=False,
        )
        grounded_projects = []
        for base_item in selected_base:
            fallback_proj = copy.deepcopy(base_item)
            fallback_proj["description"] = _condense_project_description(
                str(fallback_proj.get("description") or "")
            )
            fallback_proj["technologies"] = _ground_project_technologies(
                base_item,
                None,
                high_keywords,
                medium_keywords,
            )
            grounded_projects.append(fallback_proj)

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
    *,
    fallback_flag: list[bool] | None = None,
) -> dict[str, Any]:
    """Ground AI-selected and reordered certificates against baseline without hallucinations."""
    base_items = [x for x in (base_sec.get("items") or []) if isinstance(x, dict)]
    raw_t_items = matching_tailored.get("items")
    t_items = (
        [x for x in raw_t_items if isinstance(x, dict)] if isinstance(raw_t_items, list) else []
    )
    title = _localize_section_title(
        matching_tailored.get("title") or base_sec.get("title"),
        "certificates",
        target_language,
    )

    used_base_indices: set[int] = set()
    grounded_certs: list[dict[str, Any]] = []

    for cand in t_items:
        cand_name = str(cand.get("name") or "").strip()
        matched_idx = _match_baseline_item_index(cand_name, base_items, "name", used_base_indices)

        # Fallback match for translated EN certificate titles by (issuer, issue_date)
        if matched_idx is None and target_language == "en":
            cand_issuer = str(cand.get("issuer") or "").strip().lower()
            cand_date = str(cand.get("issue_date") or "").strip().lower()
            if cand_issuer and cand_date:
                for b_idx, base_item in enumerate(base_items):
                    if b_idx in used_base_indices:
                        continue
                    if (
                        str(base_item.get("issuer") or "").strip().lower() == cand_issuer
                        and str(base_item.get("issue_date") or "").strip().lower() == cand_date
                    ):
                        matched_idx = b_idx
                        break

        if matched_idx is None:
            continue

        used_base_indices.add(matched_idx)
        item = copy.deepcopy(base_items[matched_idx])
        if target_language == "en":
            for field in ("name", "issuer"):
                val = cand.get(field)
                if isinstance(val, str) and val.strip():
                    item[field] = val.strip()
        grounded_certs.append(item)

    if not grounded_certs and base_items:
        if fallback_flag is not None:
            fallback_flag.append(True)
        grounded_certs = copy.deepcopy(base_items)

    return {
        "id": str(base_sec.get("id") or "certificates"),
        "type": "certificates",
        "title": title,
        "items": grounded_certs,
    }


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
    *,
    fallback_flag: list[bool] | None = None,
) -> dict[str, Any]:
    """Ground AI-selected and reordered trainings/achievements against baseline items."""
    key_field = "name" if sec_type == "trainings" else "title"
    secondary_field = "organizer" if sec_type == "trainings" else "issuer"
    base_items = [x for x in (base_sec.get("items") or []) if isinstance(x, dict)]
    raw_t_items = matching_tailored.get("items")
    t_items = (
        [x for x in raw_t_items if isinstance(x, dict)] if isinstance(raw_t_items, list) else []
    )
    used_base_indices: set[int] = set()
    grounded_items: list[dict[str, Any]] = []

    for cand in t_items:
        cand_key = str(cand.get(key_field) or "").strip()
        matched_idx = _match_baseline_item_index(cand_key, base_items, key_field, used_base_indices)

        # Fallback match for translated EN titles by (organizer/issuer, date)
        if matched_idx is None and target_language == "en":
            cand_sec_val = str(cand.get(secondary_field) or "").strip().lower()
            cand_date = str(cand.get("date") or "").strip().lower()
            if cand_sec_val and cand_date:
                for b_idx, base_item in enumerate(base_items):
                    if b_idx in used_base_indices:
                        continue
                    if (
                        str(base_item.get(secondary_field) or "").strip().lower() == cand_sec_val
                        and str(base_item.get("date") or "").strip().lower() == cand_date
                    ):
                        matched_idx = b_idx
                        break

        if matched_idx is None:
            continue

        used_base_indices.add(matched_idx)
        item = copy.deepcopy(base_items[matched_idx])
        if target_language == "en":
            for field in (key_field, secondary_field):
                val = cand.get(field)
                if isinstance(val, str) and val.strip():
                    item[field] = val.strip()

        cand_desc = cand.get("description")
        if isinstance(cand_desc, str) and cand_desc.strip():
            item["description"] = cand_desc.strip()

        grounded_items.append(item)

    if not grounded_items and base_items:
        if fallback_flag is not None:
            fallback_flag.append(True)
        grounded_items = copy.deepcopy(base_items)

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
    *,
    fallback_flag: list[bool] | None = None,
) -> dict[str, Any]:
    """Normalize interests block ensuring concise list[str] items only."""
    raw_items = matching_tailored.get("items")
    if isinstance(raw_items, list):
        clean_items = [
            str(x).strip() for x in raw_items if isinstance(x, str | int | float) and str(x).strip()
        ]
    else:
        clean_items = []

    if not clean_items:
        base_items = base_sec.get("items") or []
        if base_items and fallback_flag is not None:
            fallback_flag.append(True)
        clean_items = copy.deepcopy(base_items)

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
    }


def _ground_custom(
    base_sec: dict[str, Any],
    matching_tailored: dict[str, Any],
    target_language: str,
    *,
    fallback_flag: list[bool] | None = None,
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
        if fallback_flag is not None:
            fallback_flag.append(True)
        return copy.deepcopy(base_sec)

    raw_items = matching_tailored.get("items")
    if raw_items is None:
        items: list[str] = copy.deepcopy(base_sec.get("items") or [])
    elif isinstance(raw_items, list):
        items = [
            str(x).strip() for x in raw_items if isinstance(x, str | int | float) and str(x).strip()
        ]
    else:
        if fallback_flag is not None:
            fallback_flag.append(True)
        return copy.deepcopy(base_sec)

    if content is None and not items and (base_sec.get("content") or base_sec.get("items")):
        if fallback_flag is not None:
            fallback_flag.append(True)
        return copy.deepcopy(base_sec)

    return {
        "id": sec_id,
        "type": sec_type,
        "title": title,
        "content": content,
        "items": items,
    }


def _has_meaningful_block_data(block: dict[str, Any], block_type: str) -> bool:
    """Return True if a CV section block contains non-empty content or items."""
    content = block.get("content")
    has_content = isinstance(content, str) and bool(content.strip())
    items = block.get("items")
    has_items = isinstance(items, list) and len(items) > 0

    if block_type in ("summary", "clause"):
        return has_content
    if block_type in (
        "skills",
        "experience",
        "projects",
        "education",
        "certificates",
        "languages",
        "trainings",
        "achievements",
    ):
        return has_items
    return has_content or has_items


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
        custom_instructions: str | None = None,
        max_projects: int | None = None,
    ) -> dict[str, Any]:
        """Deterministic tailoring fallback without fabricating skills or appending sections."""
        result = copy.deepcopy(baseline)
        if not result.get("job_title") and job.role_title:
            result["job_title"] = _clean_job_title(job.role_title)

        sections = result.get("sections", [])
        company = job.company_name or "Pracodawca"
        role = _clean_job_title(job.role_title) or "Specjalista"
        lang = "en" if result.get("language") == "en" else "pl"
        mode_map = section_mode_map or {}

        job_keywords_lower = [kw.lower() for kw in _extract_job_keywords(job)]
        high_keywords, medium_keywords, job_context_lower = _extract_weighted_job_signals(job)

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

            elif sec_type == "projects":
                proj_items = [
                    copy.deepcopy(x) for x in (sec.get("items") or []) if isinstance(x, dict)
                ]
                proj_items = _select_hybrid_projects(
                    proj_items,
                    max_projects=max_projects,
                    high_keywords=high_keywords,
                    medium_keywords=medium_keywords,
                    job_context_lower=job_context_lower,
                    custom_instructions=custom_instructions,
                    preserve_order_bonus=False,
                )
                for proj in proj_items:
                    proj["description"] = _condense_project_description(
                        str(proj.get("description") or "")
                    )
                    proj["technologies"] = _ground_project_technologies(
                        proj,
                        None,
                        high_keywords,
                        medium_keywords,
                    )
                sec["items"] = proj_items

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
        max_projects: int | None = None,
        warnings_out: list[CVSectionFallbackWarning] | None = None,
        source_label: str = "bazy wiedzy",
    ) -> list[dict[str, Any]]:
        """Ground tailored sections in baseline factual data and collect fallback warnings."""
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

            display_title = _localize_section_title(base_sec.get("title"), sec_type, "pl")

            matching_tailored: dict[str, Any] | None = None
            for t_sec in tailored_sections:
                if isinstance(t_sec, dict) and str(t_sec.get("id") or t_sec.get("type")) == sec_id:
                    matching_tailored = t_sec
                    break

            if not matching_tailored:
                if warnings_out is not None:
                    warnings_out.append(
                        _build_section_fallback_warning(
                            sec_id,
                            display_title,
                            "missing_from_llm",
                            source_label,
                        )
                    )
                if sec_type == "projects":
                    sanitized_sections.append(
                        _ground_projects(
                            base_sec,
                            {},
                            target_language,
                            custom_instructions=custom_instructions,
                            job=job,
                            max_projects=max_projects,
                        )
                    )
                    continue
                fallback_sec = copy.deepcopy(base_sec)
                if sec_type in SECTION_DEFAULT_TITLES:
                    fallback_sec["title"] = _localize_section_title(
                        fallback_sec.get("title"), sec_type, target_language
                    )
                sanitized_sections.append(fallback_sec)
                continue

            fallback_flag: list[bool] = []
            if sec_type in ("summary", "clause"):
                sanitized_sections.append(
                    _ground_summary_or_clause(
                        base_sec,
                        matching_tailored,
                        sec_type,
                        company,
                        target_language,
                        fallback_flag=fallback_flag,
                    )
                )
            elif sec_type == "skills":
                sanitized_sections.append(
                    _ground_skills(
                        base_sec,
                        matching_tailored,
                        target_language,
                        all_baseline_sections=baseline_sections,
                        fallback_flag=fallback_flag,
                    )
                )
            elif sec_type == "experience":
                sanitized_sections.append(
                    _ground_experience(
                        base_sec,
                        matching_tailored,
                        company,
                        target_language,
                        fallback_flag=fallback_flag,
                    )
                )
            elif sec_type == "projects":
                sanitized_sections.append(
                    _ground_projects(
                        base_sec,
                        matching_tailored,
                        target_language,
                        custom_instructions=custom_instructions,
                        job=job,
                        max_projects=max_projects,
                        fallback_flag=fallback_flag,
                    )
                )
            elif sec_type == "education":
                sanitized_sections.append(
                    _ground_education(base_sec, matching_tailored, target_language)
                )
            elif sec_type == "certificates":
                sanitized_sections.append(
                    _ground_certificates(
                        base_sec,
                        matching_tailored,
                        target_language,
                        fallback_flag=fallback_flag,
                    )
                )
            elif sec_type == "languages":
                sanitized_sections.append(
                    _ground_languages(base_sec, matching_tailored, target_language)
                )
            elif sec_type in ("trainings", "achievements"):
                sanitized_sections.append(
                    _ground_trainings_or_achievements(
                        base_sec,
                        matching_tailored,
                        sec_type,
                        target_language,
                        fallback_flag=fallback_flag,
                    )
                )
            elif sec_type == "interests":
                sanitized_sections.append(
                    _ground_interests(
                        base_sec,
                        matching_tailored,
                        target_language,
                        fallback_flag=fallback_flag,
                    )
                )
            else:
                sanitized_sections.append(
                    _ground_custom(
                        base_sec,
                        matching_tailored,
                        target_language,
                        fallback_flag=fallback_flag,
                    )
                )

            if fallback_flag and warnings_out is not None:
                warnings_out.append(
                    _build_section_fallback_warning(
                        sec_id,
                        display_title,
                        "empty_or_invalid_output",
                        source_label,
                    )
                )

        return sanitized_sections

    @staticmethod
    def _compile_page_count(layout: CVLayoutSchema) -> int | None:
        """Safely compile layout via Typst to measure resulting page count."""
        try:
            svg_pages = typst_compiler.compile_to_svg(layout)
            return max(1, len(svg_pages))
        except Exception as err:
            logger.debug("Typst page count probe skipped: %s", err)
            return None

    def _resolve_task_timeout(
        self,
        enable_thinking: bool | None,
        task_cfg: Any,
        provider: str | None,
    ) -> float:
        """Compute effective LLM request timeout based on task thinking configuration."""
        if enable_thinking is not None:
            thinking_enabled = bool(enable_thinking)
        elif provider in ("local", "ollama"):
            thinking_enabled = bool(task_cfg.local_model.enable_thinking)
        elif provider in ("api", "gemini", "openai", "openrouter"):
            thinking_enabled = bool(task_cfg.cloud_model.enable_thinking)
        elif task_cfg.routing_mode == "local":
            thinking_enabled = bool(task_cfg.local_model.enable_thinking)
        elif task_cfg.routing_mode == "cloud":
            thinking_enabled = bool(task_cfg.cloud_model.enable_thinking)
        else:
            thinking_enabled = bool(
                task_cfg.local_model.enable_thinking or task_cfg.cloud_model.enable_thinking
            )
        return 300.0 if thinking_enabled else 180.0

    def _resolve_effective_timeout(
        self,
        request: CVGenerateRequest,
        tasks_cfg: AITasksConfig,
        provider: str | None,
    ) -> float:
        """Compute effective LLM request timeout based on thinking configuration."""
        return self._resolve_task_timeout(
            request.enable_thinking,
            tasks_cfg.cv_generation,
            provider,
        )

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

        project_budget: int | None = None
        if request.tailoring_mode != "targeted_summary_keywords":
            high_keywords, medium_keywords, job_context_lower = _extract_weighted_job_signals(job)
            for sec in ai_sections:
                sec_id = str(sec.get("id") or sec.get("type") or "")
                sec_type = str(sec.get("type") or sec_id)
                if sec_type == "projects":
                    base_proj_items = [x for x in (sec.get("items") or []) if isinstance(x, dict)]
                    project_budget = _resolve_project_budget(
                        active_sections,
                        base_proj_items,
                        request.custom_instructions,
                    )
                    if isinstance(sec.get("items"), list):
                        dict_items = [x for x in sec["items"] if isinstance(x, dict)]
                        dict_items.sort(
                            key=lambda item: _score_project_relevance(
                                item,
                                high_keywords,
                                medium_keywords,
                                job_context_lower,
                                request.custom_instructions,
                            ),
                            reverse=True,
                        )
                        sec["items"] = dict_items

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
            custom_instructions=request.custom_instructions,
            max_projects=project_budget,
        )

        # 5. Invoke LLM when AI sections are present, with resilient deterministic fallback
        source_label = "presetu bazowego" if request.preset_id else "bazy wiedzy"
        used_fallback = False
        used_fallback_reason: CVSectionFallbackReason | None = None
        tailored_data: dict[str, Any]
        dynamic_schema = _build_dynamic_cv_generation_schema(ai_sections)
        effective_ctx = await llm_client.get_effective_context_window(
            task="cv_generation",
            ai_model_id=request.ai_model_id,
        )

        if ai_sections:
            system_prompt = build_cv_generation_system_prompt(
                custom_system_prompt,
                target_language=request.language,
                ai_section_ids=ai_section_ids,
                tailoring_mode=request.tailoring_mode,
                project_budget=project_budget,
                target_pages=request.target_pages,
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
                project_budget=project_budget,
                context_window=effective_ctx,
                match_report=job.match_report if isinstance(job.match_report, dict) else None,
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
                    response_schema=dynamic_schema,
                    ai_model_id=request.ai_model_id,
                )
                if not isinstance(llm_res, dict) or not isinstance(llm_res.get("sections"), list):
                    logger.warning(
                        "LLM CV generation returned invalid payload for job %s; using fallback",
                        job.id,
                    )
                    used_fallback = True
                    used_fallback_reason = "llm_error"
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
                used_fallback_reason = "llm_error"
                tailored_data = copy.deepcopy(deterministic_fallback)
        else:
            tailored_data = copy.deepcopy(deterministic_fallback)

        # 6. Programmatic Grounding Guardrail & pre-commit Pydantic validation
        section_warnings: list[CVSectionFallbackWarning] = []
        tailored_data["sections"] = self._sanitize_and_ground_tailored_sections(
            active_sections,
            tailored_data.get("sections", []),
            job,
            request.tailoring_mode,
            section_mode_map=section_mode_map,
            target_language=request.language,
            custom_instructions=request.custom_instructions,
            max_projects=project_budget,
            warnings_out=None if used_fallback else section_warnings,
            source_label=source_label,
        )

        llm_job_title = tailored_data.get("job_title")
        if not used_fallback and isinstance(llm_job_title, str) and llm_job_title.strip():
            resolved_job_title = _clean_job_title(llm_job_title)
        else:
            resolved_job_title = baseline_payload.get("job_title") or _clean_job_title(
                job.role_title
            )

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
            used_fallback_reason = "validation_error"
            section_warnings = []
            fallback_copy = copy.deepcopy(deterministic_fallback)
            fallback_copy["sections"] = self._sanitize_and_ground_tailored_sections(
                active_sections,
                fallback_copy.get("sections", []),
                job,
                request.tailoring_mode,
                section_mode_map=section_mode_map,
                target_language=request.language,
                custom_instructions=request.custom_instructions,
                max_projects=project_budget,
                source_label=source_label,
            )
            fallback_copy["full_name"] = full_name
            fallback_copy["job_title"] = baseline_payload.get("job_title") or _clean_job_title(
                job.role_title
            )
            fallback_copy["contact_info"] = contact_info
            fallback_copy["language"] = request.language
            if "styling" in baseline_payload:
                fallback_copy["styling"] = baseline_payload["styling"]
            validated_layout = CVLayoutSchema.model_validate(fallback_copy)

        if used_fallback and ai_sections:
            fallback_reason = used_fallback_reason or "llm_error"
            generation_warnings: list[CVSectionFallbackWarning] = [
                _build_section_fallback_warning(
                    str(sec.get("id") or sec.get("type") or ""),
                    _localize_section_title(
                        sec.get("title"),
                        str(sec.get("type") or sec.get("id") or ""),
                        "pl",
                    ),
                    fallback_reason,
                    source_label,
                )
                for sec in ai_sections
            ]
        else:
            generation_warnings = section_warnings

        # 6b. Typst Page-Budget Feedback Loop (optional 1-pass compression)
        page_count = self._compile_page_count(validated_layout)
        if (
            request.target_pages is not None
            and page_count is not None
            and page_count > request.target_pages
            and not used_fallback
            and ai_sections
        ):
            ai_id_set = set(ai_section_ids)
            current_ai_sections = [
                sec.model_dump(mode="json")
                for sec in validated_layout.sections
                if str(getattr(sec, "id", "") or getattr(sec, "type", "")) in ai_id_set
            ]
            if current_ai_sections:
                comp_sys, comp_user = build_page_compression_prompts(
                    target_language=request.language,
                    current_pages=page_count,
                    target_pages=request.target_pages,
                    role=role,
                    company=company,
                    ai_sections=current_ai_sections,
                )
                comp_schema = _build_dynamic_cv_generation_schema(current_ai_sections)
                try:
                    comp_res = await llm_client.generate_json(
                        system_prompt=comp_sys,
                        user_prompt=comp_user,
                        fallback_data=None,
                        provider=provider,
                        model=request.llm_model,
                        enable_thinking=False,
                        timeout=min(effective_timeout, 120.0),
                        api_key=request.api_key,
                        task="cv_generation",
                        response_schema=comp_schema,
                        ai_model_id=request.ai_model_id,
                    )
                    if isinstance(comp_res, dict) and isinstance(comp_res.get("sections"), list):
                        compressed_payload = validated_layout.model_dump(mode="json")
                        compressed_sections = self._sanitize_and_ground_tailored_sections(
                            active_sections,
                            comp_res["sections"],
                            job,
                            request.tailoring_mode,
                            section_mode_map=section_mode_map,
                            target_language=request.language,
                            custom_instructions=request.custom_instructions,
                            max_projects=project_budget,
                        )
                        compressed_payload["sections"] = compressed_sections
                        compressed_layout = CVLayoutSchema.model_validate(compressed_payload)
                        self._compile_page_count(compressed_layout)
                        validated_layout = compressed_layout
                except Exception as comp_err:
                    logger.warning(
                        "Typst page-budget compression pass failed for job %s: %s",
                        job.id,
                        comp_err,
                    )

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
        elif generation_warnings:
            summary_parts.append(
                f"[Częściowy fallback: {len(generation_warnings)} sekcji z {source_label}]"
            )
        change_summary = " | ".join(summary_parts)

        cv_version = CVVersion(
            job_offer_id=job.id,
            parent_preset_id=request.preset_id,
            version_number=next_ver,
            is_active=True,
            language=request.language,
            layout_schema=layout_dump,
            generation_warnings=[w.model_dump(mode="json") for w in generation_warnings],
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
        preview_only: bool = False,
        item_index: int | None = None,
        conversation_history: list[CVRefineTurn] | None = None,
        llm_provider: str = "default",
        llm_model: str | None = None,
        enable_thinking: bool | None = None,
        ai_model_id: UUID | None = None,
    ) -> tuple[dict[str, Any], CVVersion | None, str | None, bool]:
        """Refine a CV section block with full context, grounding, and optional preview."""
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

        from app.schemas.settings import AITasksConfig

        stmt_settings = select(AppSettings).where(AppSettings.id == 1)
        res_settings = await db.execute(stmt_settings)
        app_setting = res_settings.scalar_one_or_none()
        tasks_cfg = (
            AITasksConfig.model_validate(app_setting.tasks_config)
            if app_setting and app_setting.tasks_config
            else AITasksConfig()
        )

        effective_ctx = await llm_client.get_effective_context_window(
            task="cv_refinement",
            ai_model_id=ai_model_id,
        )
        max_desc_chars = 2500 if effective_ctx <= 16384 else 8000

        job_role = (job.role_title if job else None) or "Target Role"
        job_company = (job.company_name if job else None) or "Target Company"
        job_structured = job.structured_data if job and job.structured_data else {}
        raw_desc = (
            str(job.raw_payload.get("description_text") or "")
            if job and isinstance(job.raw_payload, dict)
            else ""
        )
        job_desc = prepare_description_for_llm(raw_desc, max_chars=max_desc_chars)

        cand_name = (candidate.full_name if candidate else None) or "Candidate"
        cand_sections = candidate.sections if candidate and candidate.sections else []
        target_language = "en" if cv_version.language == "en" else "pl"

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

        if current_block is not None:
            current_dump = current_block.model_dump(mode="json")
            current_id = current_dump.get("id") or current_dump.get("type")
            if target_block is None or current_id == block_id:
                target_block = current_dump
        elif target_block is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Section block with ID '{block_id}' not found in CV version",
            )

        target_type = str(target_block.get("type") or block_id)
        original_title = (
            target_block.get("title") if isinstance(target_block.get("title"), str) else ""
        )
        block_model_cls = _BLOCK_MODEL_MAP.get(target_type, CustomSectionBlock)
        block_schema = build_strict_llm_schema(block_model_cls)
        refine_wrapper_schema: dict[str, Any] = {
            "type": "object",
            "properties": {
                "change_explanation": {"type": "string"},
                "block": block_schema,
            },
            "required": ["change_explanation", "block"],
        }

        other_cv_sections = [
            sec
            for sec in sections
            if isinstance(sec, dict)
            and str(sec.get("id") or sec.get("type") or "") != block_id
            and str(sec.get("type") or sec.get("id") or "") != "pagebreak"
        ]

        original_items = target_block.get("items")
        valid_item_index: int | None = None
        if (
            item_index is not None
            and isinstance(original_items, list)
            and 0 <= item_index < len(original_items)
        ):
            valid_item_index = item_index

        history_dicts = [
            {"instruction": turn.instruction, "change_summary": turn.change_summary}
            for turn in (conversation_history or [])
        ]

        system_prompt, user_prompt = build_block_refinement_prompts(
            target_language=target_language,
            job_role=job_role,
            job_company=job_company,
            job_structured=job_structured,
            job_desc=job_desc,
            cand_name=cand_name,
            cand_sections=cand_sections,
            other_cv_sections=other_cv_sections,
            target_block=target_block,
            instruction=instruction,
            item_index=valid_item_index,
            conversation_history=history_dicts,
            match_report=job.match_report if job and isinstance(job.match_report, dict) else None,
        )

        original_block = copy.deepcopy(target_block)
        original_block["id"] = block_id
        original_block["type"] = target_type
        original_has_data = _has_meaningful_block_data(original_block, target_type)

        provider = llm_provider if llm_provider != "default" else None
        effective_timeout = self._resolve_task_timeout(
            enable_thinking,
            tasks_cfg.cv_refinement,
            provider,
        )

        change_explanation: str | None = None
        try:
            raw_refined = await llm_client.generate_json(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                fallback_data=original_block,
                provider=provider,
                model=llm_model,
                enable_thinking=enable_thinking,
                timeout=effective_timeout,
                task="cv_refinement",
                response_schema=refine_wrapper_schema,
                ai_model_id=ai_model_id,
            )
            if isinstance(raw_refined, dict) and isinstance(raw_refined.get("block"), dict):
                refined: Any = raw_refined["block"]
                raw_expl = raw_refined.get("change_explanation")
                if isinstance(raw_expl, str) and raw_expl.strip():
                    change_explanation = raw_expl.strip()
            else:
                refined = raw_refined
        except Exception as e:
            logger.warning("LLM block refinement failed, preserving original block: %s", e)
            refined = copy.deepcopy(original_block)

        def _validated_original() -> dict[str, Any]:
            try:
                return block_model_cls.model_validate(original_block).model_dump(mode="json")
            except ValidationError:
                block_adapter = TypeAdapter(CandidateSectionBlock)
                return block_adapter.validate_python(original_block).model_dump(mode="json")

        did_apply_refinement = False
        if not isinstance(refined, dict) or (
            refined.get("type") == "object" and "properties" in refined
        ):
            logger.warning(
                "Refined block '%s' was not a valid section object (received %s), "
                "preserving original block",
                block_id,
                type(refined).__name__,
            )
            refined_dict = _validated_original()
        else:
            candidate_block = copy.deepcopy(refined)
            candidate_block["id"] = block_id
            candidate_block["type"] = target_type

            refined_title = candidate_block.get("title")
            if (not isinstance(refined_title, str) or not refined_title.strip()) and original_title:
                candidate_block["title"] = original_title

            # Lock sibling items when refining a single entry by item_index
            if (
                valid_item_index is not None
                and isinstance(original_block.get("items"), list)
                and isinstance(candidate_block.get("items"), list)
                and valid_item_index < len(candidate_block["items"])
            ):
                merged_items = copy.deepcopy(original_block["items"])
                merged_items[valid_item_index] = candidate_block["items"][valid_item_index]
                candidate_block["items"] = merged_items

            # Programmatic factual grounding against candidate profile / original block
            kb_matching_base = next(
                (
                    sec
                    for sec in cand_sections
                    if isinstance(sec, dict)
                    and str(sec.get("id") or sec.get("type") or "") == block_id
                ),
                None,
            )
            evidence_pool = [
                original_block,
                *(sec for sec in cand_sections if isinstance(sec, dict)),
            ]
            if target_type == "summary":
                candidate_block = _ground_summary_or_clause(
                    original_block,
                    candidate_block,
                    "summary",
                    job_company,
                    target_language,
                )
            elif target_type == "skills":
                candidate_block = _ground_skills(
                    original_block,
                    candidate_block,
                    target_language,
                    all_baseline_sections=evidence_pool,
                )
            elif target_type == "experience":
                candidate_block = _ground_experience(
                    original_block,
                    candidate_block,
                    job_company,
                    target_language,
                )
            elif target_type == "projects":
                merged_proj_base = copy.deepcopy(original_block)
                if kb_matching_base and isinstance(kb_matching_base.get("items"), list):
                    existing_names = {
                        str(p.get("name") or "").strip().lower()
                        for p in (merged_proj_base.get("items") or [])
                        if isinstance(p, dict)
                    }
                    extra_kb_items = [
                        copy.deepcopy(p)
                        for p in kb_matching_base["items"]
                        if isinstance(p, dict)
                        and str(p.get("name") or "").strip().lower() not in existing_names
                    ]
                    merged_proj_base["items"] = (
                        list(merged_proj_base.get("items") or []) + extra_kb_items
                    )
                candidate_block = _ground_projects(
                    merged_proj_base,
                    candidate_block,
                    target_language,
                    custom_instructions=instruction,
                    job=job,
                    max_projects=max(
                        len(original_block.get("items") or []),
                        len(candidate_block.get("items") or []),
                    )
                    or None,
                )
            elif target_type == "education":
                candidate_block = _ground_education(
                    original_block, candidate_block, target_language
                )
            elif target_type == "certificates":
                merged_cert_base = copy.deepcopy(original_block)
                if kb_matching_base and isinstance(kb_matching_base.get("items"), list):
                    existing_certs = {
                        str(c.get("name") or "").strip().lower()
                        for c in (merged_cert_base.get("items") or [])
                        if isinstance(c, dict)
                    }
                    extra_certs = [
                        copy.deepcopy(c)
                        for c in kb_matching_base["items"]
                        if isinstance(c, dict)
                        and str(c.get("name") or "").strip().lower() not in existing_certs
                    ]
                    merged_cert_base["items"] = (
                        list(merged_cert_base.get("items") or []) + extra_certs
                    )
                candidate_block = _ground_certificates(
                    merged_cert_base, candidate_block, target_language
                )
            elif target_type in ("trainings", "achievements"):
                key_field = "name" if target_type == "trainings" else "title"
                merged_entry_base = copy.deepcopy(original_block)
                if kb_matching_base and isinstance(kb_matching_base.get("items"), list):
                    existing_keys = {
                        str(e.get(key_field) or "").strip().lower()
                        for e in (merged_entry_base.get("items") or [])
                        if isinstance(e, dict)
                    }
                    extra_entries = [
                        copy.deepcopy(e)
                        for e in kb_matching_base["items"]
                        if isinstance(e, dict)
                        and str(e.get(key_field) or "").strip().lower() not in existing_keys
                    ]
                    merged_entry_base["items"] = (
                        list(merged_entry_base.get("items") or []) + extra_entries
                    )
                candidate_block = _ground_trainings_or_achievements(
                    merged_entry_base, candidate_block, target_type, target_language
                )
            elif target_type == "languages":
                candidate_block = _ground_languages(
                    original_block, candidate_block, target_language
                )

            try:
                validated_block = block_model_cls.model_validate(candidate_block)
                refined_dict = validated_block.model_dump(mode="json")
                if original_has_data and not _has_meaningful_block_data(refined_dict, target_type):
                    logger.warning(
                        "Refined block '%s' came back empty while original had data; "
                        "preserving original block",
                        block_id,
                    )
                    refined_dict = _validated_original()
                else:
                    did_apply_refinement = True
            except ValidationError as val_err:
                logger.warning(
                    "Refined block '%s' failed strict %s validation, preserving original block: %s",
                    block_id,
                    block_model_cls.__name__,
                    val_err,
                )
                refined_dict = _validated_original()

        applied = False
        if not preview_only and target_idx >= 0 and did_apply_refinement:
            sections[target_idx] = refined_dict
            layout["sections"] = sections
            cv_version.layout_schema = layout
            cv_version.change_summary = f"Refined block '{block_id}'"
            flag_modified(cv_version, "layout_schema")
            if isinstance(cv_version.generation_warnings, list) and cv_version.generation_warnings:
                remaining_warnings = [
                    w
                    for w in cv_version.generation_warnings
                    if not (isinstance(w, dict) and str(w.get("section_id") or "") == block_id)
                ]
                if len(remaining_warnings) != len(cv_version.generation_warnings):
                    cv_version.generation_warnings = remaining_warnings
                    flag_modified(cv_version, "generation_warnings")
            await db.commit()
            await db.refresh(cv_version)
            applied = True

        return refined_dict, (cv_version if applied else None), change_explanation, applied

    async def audit_cv_visual(
        self,
        cv_version_id: UUID,
        request: CVVisualAuditRequest,
        db: AsyncSession,
    ) -> CVVisualAuditResponse:
        """Run a multimodal PDF (or structural fallback) recruiter audit on a CV version."""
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

        effective_layout = (
            request.layout_schema
            if request.layout_schema is not None
            else CVLayoutSchema.model_validate(cv_version.layout_schema)
        )
        layout_dict = effective_layout.model_dump(mode="json")

        svg_pages = typst_compiler.compile_to_svg(effective_layout)
        page_count = max(1, len(svg_pages))
        pdf_bytes = typst_compiler.compile_to_pdf(effective_layout)
        pdf_b64 = base64.b64encode(pdf_bytes).decode("ascii")

        job_role = (job.role_title if job else None) or "Target Role"
        job_company = (job.company_name if job else None) or "Target Company"
        job_structured = job.structured_data if job and job.structured_data else {}
        raw_desc = (
            str(job.raw_payload.get("description_text") or "")
            if job and isinstance(job.raw_payload, dict)
            else ""
        )
        job_desc = prepare_description_for_llm(raw_desc, max_chars=8000)

        audit_schema = build_strict_llm_schema(CVVisualAuditLLMOutput)
        provider = request.llm_provider if request.llm_provider != "default" else None

        used_multimodal_pdf = True
        sys_prompt, user_prompt = build_visual_audit_prompts(
            job_role=job_role,
            job_company=job_company,
            job_structured=job_structured,
            job_desc=job_desc,
            layout_schema=layout_dict,
            page_count=page_count,
            has_pdf_attachment=True,
        )

        raw_audit: Any = None
        try:
            raw_audit = await llm_client.generate_json(
                system_prompt=sys_prompt,
                user_prompt=user_prompt,
                fallback_data=None,
                provider=provider,
                model=request.llm_model,
                enable_thinking=request.enable_thinking,
                timeout=180.0,
                task="cv_refinement",
                response_schema=audit_schema,
                ai_model_id=request.ai_model_id,
                attachments=[{"mime_type": "application/pdf", "data_base64": pdf_b64}],
            )
        except Exception as pdf_err:
            logger.warning(
                "Multimodal PDF audit failed for CV %s, retrying text/structural audit: %s",
                cv_version_id,
                pdf_err,
            )
            used_multimodal_pdf = False
            sys_fallback, user_fallback = build_visual_audit_prompts(
                job_role=job_role,
                job_company=job_company,
                job_structured=job_structured,
                job_desc=job_desc,
                layout_schema=layout_dict,
                page_count=page_count,
                has_pdf_attachment=False,
            )
            try:
                raw_audit = await llm_client.generate_json(
                    system_prompt=sys_fallback,
                    user_prompt=user_fallback,
                    fallback_data=None,
                    provider=provider,
                    model=request.llm_model,
                    enable_thinking=request.enable_thinking,
                    timeout=180.0,
                    task="cv_refinement",
                    response_schema=audit_schema,
                    ai_model_id=request.ai_model_id,
                )
            except Exception as err:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Nie udało się wykonać audytu CV przez model AI: {err}",
                ) from err

        try:
            parsed = CVVisualAuditLLMOutput.model_validate(raw_audit)
        except ValidationError as val_err:
            logger.warning("Visual audit output failed validation: %s", val_err)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Model AI zwrócił niepoprawny format odpowiedzi audytu CV.",
            ) from val_err

        return CVVisualAuditResponse(
            overall_verdict=parsed.overall_verdict or "Audyt CV został zakończony.",
            visual_score=parsed.visual_score,
            page_count=page_count,
            used_multimodal_pdf=used_multimodal_pdf,
            strengths=parsed.strengths,
            issues=parsed.issues,
        )


cv_generator = CVGeneratorService()
