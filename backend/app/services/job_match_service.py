"""Candidate-to-offer fit scoring, compact profile digest, and strict job parsing schemas."""

from __future__ import annotations

import logging
import re
from datetime import UTC, datetime
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.candidate import CandidateProfile
from app.models.job import JobOffer
from app.schemas.candidate import build_strict_llm_schema
from app.schemas.job import (
    JobMatchEvidence,
    JobMatchReport,
    JobMatchReportLLMOutput,
    JobParsingLLMOutput,
    StructuredJobData,
)
from app.schemas.realtime import RealtimeEventPayload
from app.services.events_broadcaster import events_broadcaster
from app.services.heuristic_job_parser import prepare_description_for_llm
from app.services.llm_client import llm_client

logger = logging.getLogger(__name__)

_SKIPPED_DIGEST_SECTION_TYPES = {"clause", "interests", "pagebreak"}


def _truncate_text(text: str, limit: int) -> str:
    """Collapse whitespace and trim text cleanly to max length."""
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    if len(cleaned) <= limit:
        return cleaned
    return cleaned[: max(0, limit - 1)].rstrip() + "…"


def build_compact_candidate_digest(
    profile: CandidateProfile | None,
    *,
    max_chars: int = 2400,
) -> str:
    """Serialize CandidateProfile into a token-efficient plain-text digest for LLM matching.

    Omits contact details, GDPR/RODO clauses, interests, and empty fields to cut ~60-75%
    of input tokens compared to raw JSON while preserving all technical and career evidence.
    """
    if profile is None or not isinstance(profile.sections, list):
        return ""

    blocks: list[str] = []

    for sec in profile.sections:
        if not isinstance(sec, dict):
            continue
        sec_type = str(sec.get("type") or "").strip().lower()
        if sec_type in _SKIPPED_DIGEST_SECTION_TYPES:
            continue

        if sec_type == "summary":
            content = _truncate_text(str(sec.get("content") or ""), 320)
            if content:
                blocks.append(f"Summary: {content}")

        elif sec_type == "skills":
            skill_lines: list[str] = []
            for item in sec.get("items") or []:
                if not isinstance(item, dict):
                    continue
                cat = str(item.get("category") or "").strip()
                skills = [str(s).strip() for s in (item.get("skills") or []) if str(s).strip()]
                if skills:
                    prefix = f"{cat}: " if cat else ""
                    skill_lines.append(f"- {prefix}{', '.join(skills)}")
            if skill_lines:
                blocks.append("Skills:\n" + "\n".join(skill_lines))

        elif sec_type == "experience":
            exp_lines: list[str] = []
            for item in (sec.get("items") or [])[:6]:
                if not isinstance(item, dict):
                    continue
                pos = str(item.get("position") or "").strip()
                comp = str(item.get("company") or "").strip()
                start = str(item.get("start_date") or "").strip()
                end = str(item.get("end_date") or "").strip()
                date_part = f" ({start}-{end})" if (start or end) else ""
                header = f"{pos} @ {comp}{date_part}".strip(" @")
                if not header:
                    continue
                highlights = [
                    _truncate_text(str(h), 150)
                    for h in (item.get("highlights") or [])[:4]
                    if str(h).strip()
                ]
                if highlights:
                    exp_lines.append(f"- {header}: " + " | ".join(highlights))
                else:
                    exp_lines.append(f"- {header}")
            if exp_lines:
                blocks.append("Experience:\n" + "\n".join(exp_lines))

        elif sec_type == "projects":
            proj_lines: list[str] = []
            for item in (sec.get("items") or [])[:6]:
                if not isinstance(item, dict):
                    continue
                name = str(item.get("name") or "").strip()
                if not name:
                    continue
                techs = [
                    str(t).strip() for t in (item.get("technologies") or [])[:8] if str(t).strip()
                ]
                tech_part = f" [{', '.join(techs)}]" if techs else ""
                desc = _truncate_text(str(item.get("description") or ""), 170)
                line = f"- {name}{tech_part}"
                if desc:
                    line += f": {desc}"
                proj_lines.append(line)
            if proj_lines:
                blocks.append("Projects:\n" + "\n".join(proj_lines))

        elif sec_type == "education":
            edu_lines: list[str] = []
            for item in (sec.get("items") or [])[:3]:
                if not isinstance(item, dict):
                    continue
                degree = str(item.get("degree") or "").strip()
                field = str(item.get("field_of_study") or "").strip()
                inst = str(item.get("institution") or "").strip()
                parts = [p for p in (degree, field) if p]
                if parts or inst:
                    edu_lines.append(f"- {' '.join(parts)} @ {inst}".strip(" @"))
            if edu_lines:
                blocks.append("Education:\n" + "\n".join(edu_lines))

        elif sec_type == "languages":
            lang_items: list[str] = []
            for item in (sec.get("items") or [])[:6]:
                if not isinstance(item, dict):
                    continue
                lang = str(item.get("language") or "").strip()
                lvl = str(item.get("proficiency") or "").strip()
                if lang:
                    lang_items.append(f"{lang} ({lvl})" if lvl else lang)
            if lang_items:
                blocks.append("Languages: " + ", ".join(lang_items))

        elif sec_type in ("certificates", "trainings", "achievements"):
            entries: list[str] = []
            for item in (sec.get("items") or [])[:5]:
                if not isinstance(item, dict):
                    continue
                label = str(item.get("name") or item.get("title") or "").strip()
                issuer = str(item.get("issuer") or item.get("organizer") or "").strip()
                if label:
                    entries.append(f"{label} ({issuer})" if issuer else label)
            if entries:
                blocks.append(f"{sec_type.capitalize()}: " + "; ".join(entries))

    if not blocks:
        return ""

    digest = "\n".join(blocks)
    if len(digest) <= max_chars:
        return digest

    # Trim cleanly at line boundary
    kept_lines: list[str] = []
    used = 0
    for line in digest.splitlines():
        if used + len(line) + 1 > max_chars:
            break
        kept_lines.append(line)
        used += len(line) + 1
    return "\n".join(kept_lines).strip()


def build_strict_job_parsing_schema(
    *,
    requested_fields: list[str],
    include_match_report: bool,
) -> dict[str, Any]:
    """Build a flat, $defs-free JSON Schema containing ONLY missing job fields + optional match."""
    full_schema = build_strict_llm_schema(JobParsingLLMOutput)
    all_props = full_schema.get("properties", {})

    properties: dict[str, Any] = {}
    required: list[str] = []

    for field_name in requested_fields:
        if field_name in all_props:
            properties[field_name] = all_props[field_name]
            required.append(field_name)

    if include_match_report:
        properties["match_report"] = build_strict_llm_schema(JobMatchReportLLMOutput)
        required.append("match_report")

    return {
        "type": "object",
        "properties": properties,
        "required": required,
        "additionalProperties": False,
    }


def build_standalone_match_schema() -> dict[str, Any]:
    """Build a flat, $defs-free JSON Schema for standalone candidate-to-offer matching."""
    return build_strict_llm_schema(JobMatchReportLLMOutput)


def build_match_report_prompt_rule() -> str:
    """Return concise instruction block for generating match_report in Polish."""
    return (
        "CANDIDATE FIT ANALYSIS ('match_report', ALL text strictly in Polish for UI): "
        "Compare the job offer honestly against the Candidate Profile. "
        "Set 'overall_score' (0-100) based on real overlap with must-have requirements and stack "
        "(do not inflate). Write a 1-2 sentence 'positioning_summary', list 'matched_keywords' "
        "present in the profile, list genuine 'missing_requirements' absent from the profile, "
        "map 4-8 top offer requirements in 'requirement_mappings' (status: matched/partial/missing "
        "with concrete evidence from the profile), and add 2-3 actionable 'recommendations'. "
        "NEVER fabricate skills or experience not present in the Candidate Profile."
    )


def finalize_match_report(raw_match: object) -> JobMatchReport | None:
    """Validate raw LLM match_report dict and attach current UTC generated_at timestamp."""
    if not isinstance(raw_match, dict):
        return None
    try:
        parsed = JobMatchReportLLMOutput.model_validate(raw_match)
        return JobMatchReport(
            **parsed.model_dump(),
            generated_at=datetime.now(UTC),
        )
    except ValidationError as err:
        logger.warning("LLM match_report validation failed: %s", err)
        return None


def _collect_candidate_evidence_text(profile: CandidateProfile | None) -> str:
    """Flatten candidate profile skills, experience, projects, summary into lowercase text."""
    if profile is None or not isinstance(profile.sections, list):
        return ""

    chunks: list[str] = []
    for sec in profile.sections:
        if not isinstance(sec, dict):
            continue
        sec_type = str(sec.get("type") or "").lower()
        if sec_type in _SKIPPED_DIGEST_SECTION_TYPES:
            continue
        if sec.get("content"):
            chunks.append(str(sec["content"]))
        for item in sec.get("items") or []:
            if not isinstance(item, dict):
                continue
            for key in (
                "category",
                "position",
                "company",
                "name",
                "role",
                "description",
                "degree",
                "field_of_study",
                "language",
                "title",
                "issuer",
            ):
                val = item.get(key)
                if val:
                    chunks.append(str(val))
            for list_key in ("skills", "highlights", "technologies"):
                vals = item.get(list_key)
                if isinstance(vals, list):
                    chunks.extend(str(v) for v in vals if v)
    return " ".join(chunks).lower()


def build_deterministic_job_match_report(
    job: JobOffer,
    structured: StructuredJobData | None,
    profile: CandidateProfile | None,
) -> JobMatchReport | None:
    """Compute a deterministic keyword-based match report when AI is disabled or unavailable."""
    evidence_lower = _collect_candidate_evidence_text(profile)
    if not evidence_lower.strip():
        return None

    raw_payload = job.raw_payload if isinstance(job.raw_payload, dict) else {}
    raw_keywords: list[str] = []
    if structured:
        raw_keywords.extend(structured.tech_stack or [])
    raw_keywords.extend(str(t) for t in (raw_payload.get("tech_stack_raw") or []) if t)

    dedup_kw: list[str] = []
    seen: set[str] = set()
    for kw in raw_keywords:
        clean = kw.strip()
        low = clean.lower()
        if clean and low not in seen:
            seen.add(low)
            dedup_kw.append(clean)

    matched: list[str] = []
    missing: list[str] = []
    mappings: list[JobMatchEvidence] = []

    for kw in dedup_kw[:12]:
        kw_low = kw.lower()
        is_hit = len(kw_low) >= 2 and bool(
            re.search(
                rf"(?<![A-Za-z0-9_]){re.escape(kw_low)}(?![A-Za-z0-9_])",
                evidence_lower,
            )
        )
        if is_hit:
            matched.append(kw)
            mappings.append(
                JobMatchEvidence(
                    requirement=kw,
                    evidence="Potwierdzone w bazie wiedzy kandydata.",
                    status="matched",
                )
            )
        else:
            missing.append(kw)
            mappings.append(
                JobMatchEvidence(
                    requirement=kw,
                    evidence="Brak bezpośredniej wzmianki w bazie wiedzy kandydata.",
                    status="missing",
                )
            )

    total = len(matched) + len(missing)
    score = round((len(matched) / total) * 100) if total > 0 else 50
    role = job.role_title or "docelowe stanowisko"
    company = job.company_name or "pracodawcy"

    return JobMatchReport(
        overall_score=max(0, min(100, score)),
        positioning_summary=(
            f"Wstępna ocena dopasowania do roli {role} w {company} na podstawie pokrycia "
            f"{len(matched)}/{total} technologii ze stacku oferty."
            if total > 0
            else f"Wstępna ocena dopasowania do roli {role} w {company} (brak jawnego stacku)."
        ),
        matched_keywords=matched[:12],
        missing_requirements=missing[:8],
        requirement_mappings=mappings[:8],
        recommendations=(
            [
                f"Uzupełnij profil lub przygotuj przykłady z: {', '.join(missing[:3])}."
                if missing
                else (
                    "Dobre pokrycie kluczowych technologii — przygotuj konkretne przykłady "
                    "projektów na rozmowę."
                )
            ]
        ),
        generated_at=datetime.now(UTC),
    )


async def load_candidate_profile(session: AsyncSession) -> CandidateProfile | None:
    """Fetch the primary CandidateProfile row if present."""
    stmt = select(CandidateProfile).limit(1)
    result = await session.execute(stmt)
    return result.scalar_one_or_none()


async def evaluate_job_match_with_ai(
    job: JobOffer,
    structured: StructuredJobData | None,
    profile: CandidateProfile | None,
) -> JobMatchReport | None:
    """Evaluate candidate-to-offer fit using the dedicated 'job_matching' AI task model."""
    model_profile = await llm_client.get_effective_model_profile(task="job_matching")
    ctx_window = int(model_profile.get("context_window") or 32768)
    is_cloud = model_profile.get("kind") == "cloud"

    digest_budget = 2800 if (is_cloud or ctx_window >= 16384) else 1800
    candidate_digest = build_compact_candidate_digest(profile, max_chars=digest_budget)
    if not candidate_digest:
        return None

    structured_dict = (
        structured.model_dump(mode="json")
        if structured is not None
        else (job.structured_data if isinstance(job.structured_data, dict) else {})
    )
    raw_payload = job.raw_payload if isinstance(job.raw_payload, dict) else {}

    offer_lines: list[str] = [
        f"Title: {job.role_title or raw_payload.get('title') or 'Nieznane stanowisko'}",
        f"Company: {job.company_name or raw_payload.get('company') or 'Nieznana firma'}",
    ]
    if structured_dict.get("experience_level"):
        offer_lines.append(f"Level: {structured_dict['experience_level']}")
    if structured_dict.get("role_summary"):
        offer_lines.append(f"Summary: {structured_dict['role_summary']}")
    if structured_dict.get("tech_stack"):
        offer_lines.append("Tech stack: " + ", ".join(structured_dict["tech_stack"][:20]))
    if structured_dict.get("must_have"):
        offer_lines.append(
            "Must-have:\n" + "\n".join(f"- {m}" for m in structured_dict["must_have"][:15])
        )
    if structured_dict.get("nice_to_have"):
        offer_lines.append(
            "Nice-to-have:\n" + "\n".join(f"- {n}" for n in structured_dict["nice_to_have"][:10])
        )

    # Include compressed raw description only if structured requirements are sparse
    if not structured_dict.get("must_have"):
        desc_budget = 4500 if (is_cloud or ctx_window >= 16384) else 2500
        raw_desc = str(raw_payload.get("description_text") or "")
        compressed = prepare_description_for_llm(raw_desc, max_chars=desc_budget)
        if compressed:
            offer_lines.append(f"Description:\n{compressed}")

    system_prompt = (
        "You are an ATS Recruitment Analyst. Return ONLY a JSON object matching the schema.\n"
        + build_match_report_prompt_rule()
    )
    user_prompt = (
        "=== JOB OFFER ===\n"
        + "\n".join(offer_lines)
        + "\n\n=== CANDIDATE PROFILE ===\n"
        + candidate_digest
    )

    parsed_data = await llm_client.generate_json(
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        fallback_data=None,
        enable_thinking=None,
        task="job_matching",
        response_schema=build_standalone_match_schema(),
        max_tokens=1100,
        temperature=0.1,
    )

    report = finalize_match_report(parsed_data)
    if report is None:
        raise RuntimeError("Model AI zwrócił niepoprawny raport dopasowania.")
    return report


async def recalculate_job_match_report(
    session: AsyncSession,
    job: JobOffer,
) -> JobMatchReport:
    """Recalculate candidate-to-offer fit report on explicit manual user request."""
    profile = await load_candidate_profile(session)
    report = await evaluate_job_match_with_ai(job, None, profile)
    if report is None:
        raise ValueError(
            "Baza wiedzy kandydata jest pusta. Uzupełnij profil kandydata przed "
            "obliczeniem dopasowania."
        )

    job.match_report = report.model_dump(mode="json")
    await session.commit()
    await session.refresh(job)
    await events_broadcaster.broadcast(
        "job_updated",
        RealtimeEventPayload(
            job_id=job.id,
            role_title=job.role_title,
            company_name=job.company_name,
            status=job.status,
            message="Zaktualizowano analizę dopasowania kandydata do oferty",
        ),
    )
    return report
