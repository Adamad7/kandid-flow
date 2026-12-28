"""Candidate Knowledge Base parser and default seeder service."""

import asyncio
import base64
import copy
import html
import logging
import re
import uuid
from typing import Any

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.models.candidate import CandidateProfile
from app.schemas.candidate import (
    DEFAULT_SECTION_CONFIGS,
    AchievementItem,
    AchievementsSectionBlock,
    AchievementsSectionLLMOutput,
    CandidateAIFillRequest,
    CandidateContactInfo,
    CandidateFlatLLMOutput,
    CandidateLightSectionsLLMOutput,
    CertificateItem,
    CertificatesSectionBlock,
    CertificatesSectionLLMOutput,
    ClauseSectionBlock,
    EducationItem,
    EducationSectionBlock,
    EducationSectionLLMOutput,
    ExperienceItem,
    ExperienceSectionBlock,
    ExperienceSectionLLMOutput,
    InterestsSectionBlock,
    InterestsSectionLLMOutput,
    LanguageItem,
    LanguagesSectionBlock,
    LanguagesSectionLLMOutput,
    ProjectItem,
    ProjectsSectionBlock,
    ProjectsSectionLLMOutput,
    SkillCategoryItem,
    SkillsSectionBlock,
    SkillsSectionLLMOutput,
    SummarySectionBlock,
    SummarySectionLLMOutput,
    TrainingItem,
    TrainingsSectionBlock,
    TrainingsSectionLLMOutput,
    build_strict_llm_schema,
)
from app.services.llm_client import llm_client

logger = logging.getLogger(__name__)

DEFAULT_CANDIDATE_DATA: dict[str, Any] = {
    "full_name": "Jan Kowalski",
    "contact_info": {
        "email": "jan.kowalski@example.com",
        "phone": "+48 500 123 456",
        "location": "Warszawa, Polska",
        "github": "github.com/jankowalski",
        "linkedin": "linkedin.com/in/jankowalski",
        "portfolio": "https://jankowalski.dev",
    },
    "default_sections": copy.deepcopy(DEFAULT_SECTION_CONFIGS),
    "sections": [
        {
            "id": "summary",
            "type": "summary",
            "title": "O mnie",
            "content": (
                "Junior DevOps / Platform Engineer z praktycznym doświadczeniem "
                "w automatyzacji CI/CD, konteneryzacji Docker oraz orkiestracji "
                "Kubernetes. Pasjonat kultury GitOps oraz infrastruktury jako kodu (IaC)."
            ),
        },
        {
            "id": "skills",
            "type": "skills",
            "title": "Umiejętności",
            "items": [
                {
                    "category": "Platform & Cloud",
                    "skills": [
                        "Docker",
                        "Kubernetes",
                        "Helm",
                        "Terraform",
                        "AWS",
                        "Linux",
                    ],
                },
                {
                    "category": "CI/CD & Monitoring",
                    "skills": ["GitHub Actions", "GitLab CI", "Prometheus", "Grafana"],
                },
                {
                    "category": "Programowanie & Narzędzia",
                    "skills": ["Python", "FastAPI", "Bash", "PostgreSQL", "Git"],
                },
            ],
        },
        {
            "id": "experience",
            "type": "experience",
            "title": "Doświadczenie zawodowe",
            "items": [
                {
                    "position": "Junior Cloud & DevOps Specialist",
                    "company": "CloudScale Solutions Sp. z o.o.",
                    "location": "Warszawa / Hybrydowo",
                    "start_date": "2023-04",
                    "end_date": "present",
                    "highlights": [
                        "Wdrażanie i utrzymanie manifestów K8s w środowiskach dev/prod.",
                        "Budowanie pipeline'ów CI/CD w GitHub Actions (skrócenie o 45%).",
                        "Automatyzacja provisioningu w AWS przy użyciu Terraform.",
                    ],
                },
                {
                    "position": "Praktykant DevOps",
                    "company": "InnoTech Labs",
                    "location": "Warszawa",
                    "start_date": "2022-07",
                    "end_date": "2022-10",
                    "highlights": [
                        "Konteneryzacja aplikacji z użyciem wieloetapowych Dockerfile.",
                        "Konfiguracja metryk i dashboardów w Prometheus oraz Grafana.",
                    ],
                },
            ],
        },
        {
            "id": "projects",
            "type": "projects",
            "title": "Projekty",
            "items": [
                {
                    "name": "KandidFlow",
                    "role": "Współtwórca & Inżynier Platformy",
                    "url": "github.com/Adamad7/kandid-flow",
                    "start_date": "2024",
                    "end_date": "present",
                    "description": (
                        "Samodzielna platforma do automatyzacji rekrutacji IT "
                        "oparta na FastAPI, Typst i React."
                    ),
                    "technologies": [
                        "Python",
                        "FastAPI",
                        "Typst",
                        "Docker",
                        "PostgreSQL",
                        "React",
                    ],
                },
                {
                    "name": "GitOps Home Lab",
                    "role": "Twórca",
                    "url": "github.com/jankowalski/homelab-gitops",
                    "start_date": "2023",
                    "end_date": "2024",
                    "description": ("Klaster K3s zarządzany w podejściu GitOps z ArgoCD i Helm."),
                    "technologies": ["Kubernetes", "ArgoCD", "K3s", "Helm", "Linux"],
                },
            ],
        },
        {
            "id": "education",
            "type": "education",
            "title": "Edukacja",
            "items": [
                {
                    "institution": "Politechnika Warszawska",
                    "degree": "Inżynier Informatyki",
                    "field_of_study": "Systemy Teleinformatyczne i Sieci",
                    "start_date": "2020-10",
                    "end_date": "2024-02",
                }
            ],
        },
        {
            "id": "certificates",
            "type": "certificates",
            "title": "Certyfikaty",
            "items": [
                {
                    "name": "CKA: Certified Kubernetes Administrator",
                    "issuer": "The Linux Foundation / CNCF",
                    "issue_date": "2024-05",
                },
                {
                    "name": "AWS Certified Cloud Practitioner",
                    "issuer": "Amazon Web Services",
                    "issue_date": "2023-11",
                },
            ],
        },
        {
            "id": "languages",
            "type": "languages",
            "title": "Znajomość języków",
            "items": [
                {"name": "Polski", "level": "Ojczysty (Native)"},
                {"name": "Angielski", "level": "C1"},
                {"name": "Niemiecki", "level": "B2"},
            ],
        },
        {
            "id": "trainings",
            "type": "trainings",
            "title": "Szkolenia",
            "items": [
                {
                    "name": "Zaawansowane wzorce Kubernetes i Service Mesh (Istio)",
                    "organizer": "Cloud Academy",
                    "date": "2024",
                    "description": (
                        "Zaawansowana orkiestracja mikroserwisów, routing ruchu i observability."
                    ),
                },
                {
                    "name": "Production-grade CI/CD z GitHub Actions",
                    "organizer": "DevOps School",
                    "date": "2023",
                    "description": (
                        "Bezpieczeństwo pipeline'ów, self-hosted runnery i automatyzacja wydań."
                    ),
                },
            ],
        },
        {
            "id": "achievements",
            "type": "achievements",
            "title": "Osiągnięcia",
            "items": [
                {
                    "title": "Zwycięzca Hackathonu CloudTech 2023",
                    "issuer": "TechFest Polska",
                    "date": "2023",
                    "description": (
                        "Zaprojektowanie i wdrożenie automatycznego systemu autotuningu klastra "
                        "K8s w 24 godziny."
                    ),
                },
            ],
        },
        {
            "id": "interests",
            "type": "interests",
            "title": "Zainteresowania",
            "items": [
                "Automatyka domowa (Home Assistant)",
                "Open Source",
                "Kolarstwo gravelowe",
            ],
        },
        {
            "id": "clause",
            "type": "clause",
            "title": "Klauzula RODO",
            "content": (
                "Wyrażam zgodę na przetwarzanie moich danych osobowych "
                "dla potrzeb niezbędnych do realizacji procesu rekrutacji zgodnie "
                "z RODO."
            ),
        },
    ],
}

CANDIDATE_PARSER_SYSTEM_PROMPT = (
    "You are an expert HR/CV structured data extraction assistant.\n"
    "Extract candidate information from the input (resume, CV, LinkedIn export, bio, "
    "or notes in Polish or English) into valid JSON matching the provided schema.\n\n"
    "RULES:\n"
    "1. STRICT GROUNDING: Extract ONLY facts explicitly present in the input. "
    "NEVER invent, guess, or extrapolate items. Use '' or [] ONLY when truly absent.\n"
    "2. COMPLETENESS: Extract EVERY entry in every section (every job, project, school, "
    "certificate, course, award, language, skill). Never truncate lists.\n"
    "3. DATES (ISO): Convert DD.MM.YYYY -> YYYY-MM-DD, MM.YYYY -> YYYY-MM, YYYY -> YYYY, "
    "ongoing/'obecnie'/'do dziś' -> 'present'. Never output timestamps ('T00:00:00Z'). "
    "Always fill both start_date and end_date when a range is given.\n"
    "4. SECTION SEPARATION:\n"
    "   - education: ONLY universities, schools, colleges, and academic degrees. "
    "Never place in projects.\n"
    "   - certificates: ONLY certifications, diplomas, credentials, and state exams "
    "(CCNA, AWS, OKE, GCP). Never place in projects.\n"
    "   - experience: ONLY jobs, employment, and internships (Praktykant, Stażysta). "
    "Split responsibilities into 1-4 concise highlights. Never place in projects.\n"
    "   - projects: ONLY technical projects, apps, repos, homelab, and engineering systems. "
    "Write substantive technical descriptions (purpose, architecture, features, metrics), "
    "extract ALL mentioned technologies, URLs, and roles.\n"
    "   - skills: Group logically by category; preserve exact library/tool/framework names.\n"
    "   - trainings: When courses are grouped under an organizer heading, assign that "
    "organizer and exact date to every course.\n"
    "   - interests: ONLY concise topic tags in items (max 30, never invent hobbies, "
    "no narrative paragraphs).\n"
    "   - Unmapped headings (e.g. Publikacje, Wolontariat, Działalność dodatkowa): map "
    "faithfully to the closest section (achievements, experience, projects, or summary) "
    "instead of dropping them.\n"
    "5. Return ONLY valid JSON adhering strictly to the schema."
)

CANDIDATE_PDF_SYSTEM_PROMPT = (
    CANDIDATE_PARSER_SYSTEM_PROMPT
    + "\n6. MULTIMODAL PDF: Read ALL pages, multi-column layouts, sidebars, headers, tables, "
    "and hyperlinks faithfully without omitting any section or contact detail."
)

STANDARD_SECTION_ORDER: list[str] = [
    "summary",
    "skills",
    "experience",
    "projects",
    "education",
    "certificates",
    "languages",
    "trainings",
    "achievements",
    "interests",
    "clause",
]

DEFAULT_SECTION_SKELETONS: dict[str, dict[str, Any]] = {
    "summary": {
        "id": "summary",
        "type": "summary",
        "title": "O mnie",
        "content": "",
    },
    "skills": {
        "id": "skills",
        "type": "skills",
        "title": "Umiejętności",
        "items": [],
    },
    "experience": {
        "id": "experience",
        "type": "experience",
        "title": "Doświadczenie zawodowe",
        "items": [],
    },
    "projects": {
        "id": "projects",
        "type": "projects",
        "title": "Projekty",
        "items": [],
    },
    "education": {
        "id": "education",
        "type": "education",
        "title": "Edukacja",
        "items": [],
    },
    "certificates": {
        "id": "certificates",
        "type": "certificates",
        "title": "Certyfikaty",
        "items": [],
    },
    "languages": {
        "id": "languages",
        "type": "languages",
        "title": "Znajomość języków",
        "items": [],
    },
    "trainings": {
        "id": "trainings",
        "type": "trainings",
        "title": "Szkolenia",
        "items": [],
    },
    "achievements": {
        "id": "achievements",
        "type": "achievements",
        "title": "Osiągnięcia",
        "items": [],
    },
    "interests": {
        "id": "interests",
        "type": "interests",
        "title": "Zainteresowania",
        "items": [],
    },
    "clause": {
        "id": "clause",
        "type": "clause",
        "title": "Klauzula RODO",
        "content": "",
    },
}


_PRESENT_DATE_TOKENS = frozenset(
    {
        "obecnie",
        "aktualnie",
        "teraz",
        "trwa",
        "do dziś",
        "do dzis",
        "do teraz",
        "ongoing",
        "present",
        "now",
        "current",
    }
)


def _preprocess_raw_text(text: str) -> str:
    """Pre-clean HTML entities, Affine export artifacts, HR lines, and Markdown escapes."""
    if not text or not isinstance(text, str):
        return text

    cleaned = html.unescape(text)
    cleaned = re.sub(r"(?m)(^|[ \t])20;(?=\d{1,2}\.\d{1,2}\.\d{4}\b)", r"\1", cleaned)

    out_lines: list[str] = []
    in_fence = False
    fence_char = ""

    for line in cleaned.splitlines(keepends=True):
        stripped = line.lstrip()
        if not in_fence:
            m_open = re.match(r"^(```+|~~~+)", stripped)
            if m_open:
                in_fence = True
                fence_char = m_open.group(1)[0]
                out_lines.append(line)
                continue
        else:
            if stripped.startswith(fence_char * 3) and stripped.strip(fence_char + " \t\r\n") == "":
                in_fence = False
                fence_char = ""
            out_lines.append(line)
            continue

        line_ending = ""
        if line.endswith("\r\n"):
            line_ending = "\r\n"
        elif line.endswith("\n"):
            line_ending = "\n"
        body = line[: len(line) - len(line_ending)] if line_ending else line

        if re.match(r"^[ \t]*(?:\*{3,}|-{3,}|_{3,})[ \t]*$", body):
            out_lines.append(line_ending)
            continue

        body = body.replace(r"\_", "_").replace(r"\~", "~")
        body = re.sub(
            r"(^[ \t]*\\\*[ \t])|\\\*",
            lambda m: m.group(1) if m.group(1) is not None else "*",
            body,
        )
        out_lines.append(body + line_ending)

    return "".join(out_lines)


def _normalize_date_str(raw: Any) -> str:
    """Normalize candidate date strings into ISO format (YYYY-MM-DD, YYYY-MM, YYYY, or present)."""
    if raw is None:
        return ""
    s = str(raw).strip()
    if not s:
        return ""

    s = re.sub(r"^20;(?=\d)", "", s).strip()
    if not s:
        return ""

    if s.lower() in _PRESENT_DATE_TOKENS:
        return "present"

    m_iso_ts = re.match(r"^(\d{4}-\d{2}-\d{2})T.*$", s)
    if m_iso_ts:
        return m_iso_ts.group(1)

    m_dmy = re.match(r"^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$", s)
    if m_dmy:
        day = int(m_dmy.group(1))
        month = int(m_dmy.group(2))
        year = int(m_dmy.group(3))
        if 1 <= day <= 31 and 1 <= month <= 12:
            return f"{year:04d}-{month:02d}-{day:02d}"

    m_my = re.match(r"^(\d{1,2})[./-](\d{4})$", s)
    if m_my:
        month = int(m_my.group(1))
        year = int(m_my.group(2))
        if 1 <= month <= 12:
            return f"{year:04d}-{month:02d}"

    m_ymd = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})$", s)
    if m_ymd:
        year = int(m_ymd.group(1))
        month = int(m_ymd.group(2))
        day = int(m_ymd.group(3))
        if 1 <= month <= 12 and 1 <= day <= 31:
            return f"{year:04d}-{month:02d}-{day:02d}"

    m_ym = re.match(r"^(\d{4})-(\d{1,2})$", s)
    if m_ym:
        year = int(m_ym.group(1))
        month = int(m_ym.group(2))
        if 1 <= month <= 12:
            return f"{year:04d}-{month:02d}"

    if re.match(r"^\d{4}$", s):
        return s

    return s


def _extract_raw_sections(parsed_data: dict[str, Any]) -> list[dict[str, Any]]:
    """Extract raw section list from LLM output, handling varied response structures."""
    if not isinstance(parsed_data, dict):
        return []

    sections = parsed_data.get("sections")

    # Case 1: "sections" is a list
    if isinstance(sections, list):
        return [s for s in sections if isinstance(s, dict)]

    # Case 2: "sections" is a dictionary (keyed by section id or index)
    if isinstance(sections, dict):
        result: list[dict[str, Any]] = []
        for key, val in sections.items():
            if isinstance(val, dict):
                sec = dict(val)
                sec.setdefault("id", key)
                sec.setdefault("type", key)
                result.append(sec)
            elif isinstance(val, list):
                result.append({"id": key, "type": key, "items": val})
            elif isinstance(val, str):
                result.append({"id": key, "type": key, "content": val})
        if result:
            return result

    # Case 3: Sections are placed as top-level keys in parsed_data
    top_level_sections: list[dict[str, Any]] = []
    for key in STANDARD_SECTION_ORDER:
        if key in parsed_data:
            val = parsed_data[key]
            if isinstance(val, dict):
                sec = dict(val)
                sec.setdefault("id", key)
                sec.setdefault("type", key)
                top_level_sections.append(sec)
            elif isinstance(val, list):
                top_level_sections.append({"id": key, "type": key, "items": val})
            elif isinstance(val, str):
                top_level_sections.append({"id": key, "type": key, "content": val})

    if top_level_sections:
        return top_level_sections

    return []


def _sanitize_parsed_sections(raw_sections: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Sanitize and validate raw sections from LLM output into compliant schema dicts.

    Guarantees all 11 standard sections are present in the returned list.
    """
    sanitized: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for sec in raw_sections:
        if not isinstance(sec, dict):
            continue
        sec_type = str(sec.get("type") or sec.get("id") or "").strip().lower()

        if sec_type in seen_ids:
            continue

        if sec_type == "summary":
            content_val = sec.get("content") or sec.get("description") or sec.get("text") or ""
            block = SummarySectionBlock(
                id="summary",
                type="summary",
                title=sec.get("title") or "O mnie",
                content=str(content_val),
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("summary")

        elif sec_type == "skills":
            raw_items = sec.get("items") or sec.get("skills") or []
            items: list[SkillCategoryItem] = []
            if isinstance(raw_items, list):
                for it in raw_items:
                    if isinstance(it, dict):
                        cat_name = str(
                            it.get("category") or it.get("name") or "Umiejętności"
                        ).strip()
                        raw_skills = it.get("skills") or it.get("items") or []
                        if isinstance(raw_skills, str):
                            raw_list = [s.strip() for s in raw_skills.split(",") if s.strip()]
                        elif isinstance(raw_skills, list):
                            raw_list = [str(s).strip() for s in raw_skills if str(s).strip()]
                        else:
                            raw_list = []
                        skills_list: list[str] = []
                        seen_skills_lower: set[str] = set()
                        for skill in raw_list:
                            skill_low = skill.lower()
                            if skill_low not in seen_skills_lower:
                                skills_list.append(skill)
                                seen_skills_lower.add(skill_low)
                        if skills_list:
                            items.append(SkillCategoryItem(category=cat_name, skills=skills_list))
                    elif isinstance(it, str) and it.strip():
                        items.append(
                            SkillCategoryItem(category="Umiejętności", skills=[it.strip()])
                        )
            block = SkillsSectionBlock(
                id="skills",
                type="skills",
                title=sec.get("title") or "Umiejętności",
                items=items,
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("skills")

        elif sec_type == "experience":
            raw_items = sec.get("items") or []
            exp_items: list[ExperienceItem] = []
            if isinstance(raw_items, list):
                for it in raw_items:
                    if isinstance(it, dict):
                        pos = str(
                            it.get("position") or it.get("role") or it.get("title") or ""
                        ).strip()
                        comp = str(
                            it.get("company") or it.get("employer") or it.get("organization") or ""
                        ).strip()
                        if not pos and not comp:
                            continue
                        s_date = _normalize_date_str(
                            it.get("start_date") or it.get("startDate") or it.get("from") or ""
                        )
                        e_date = _normalize_date_str(
                            it.get("end_date") or it.get("endDate") or it.get("to") or ""
                        )
                        loc = str(it.get("location") or "").strip()
                        raw_hl = (
                            it.get("highlights")
                            or it.get("responsibilities")
                            or it.get("description")
                            or []
                        )
                        if isinstance(raw_hl, str):
                            highlights = [raw_hl.strip()] if raw_hl.strip() else []
                        elif isinstance(raw_hl, list):
                            highlights = [str(h).strip() for h in raw_hl if str(h).strip()]
                        else:
                            highlights = []
                        exp_items.append(
                            ExperienceItem(
                                position=pos,
                                company=comp,
                                location=loc,
                                start_date=s_date,
                                end_date=e_date,
                                highlights=highlights,
                            )
                        )
            block = ExperienceSectionBlock(
                id="experience",
                type="experience",
                title=sec.get("title") or "Doświadczenie zawodowe",
                items=exp_items,
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("experience")

        elif sec_type == "projects":
            raw_items = sec.get("items") or []
            proj_items: list[ProjectItem] = []
            if isinstance(raw_items, list):
                for it in raw_items:
                    if isinstance(it, dict):
                        name = str(it.get("name") or it.get("title") or "").strip()
                        if not name:
                            continue
                        role = str(it.get("role") or "").strip()
                        url = str(it.get("url") or it.get("link") or "").strip()
                        s_date = _normalize_date_str(
                            it.get("start_date") or it.get("startDate") or it.get("from") or ""
                        )
                        e_date = _normalize_date_str(
                            it.get("end_date") or it.get("endDate") or it.get("to") or ""
                        )
                        desc = str(it.get("description") or "").strip()
                        raw_tech = it.get("technologies") or it.get("tech") or it.get("stack") or []
                        if isinstance(raw_tech, str):
                            techs = [t.strip() for t in raw_tech.split(",") if t.strip()]
                        elif isinstance(raw_tech, list):
                            techs = [str(t).strip() for t in raw_tech if str(t).strip()]
                        else:
                            techs = []
                        proj_items.append(
                            ProjectItem(
                                name=name,
                                role=role,
                                url=url,
                                start_date=s_date,
                                end_date=e_date,
                                description=desc,
                                technologies=techs,
                            )
                        )
            block = ProjectsSectionBlock(
                id="projects",
                type="projects",
                title=sec.get("title") or "Projekty",
                items=proj_items,
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("projects")

        elif sec_type == "education":
            raw_items = sec.get("items") or []
            edu_items: list[EducationItem] = []
            if isinstance(raw_items, list):
                for it in raw_items:
                    if isinstance(it, dict):
                        inst = str(
                            it.get("institution") or it.get("school") or it.get("university") or ""
                        ).strip()
                        deg = str(it.get("degree") or it.get("title") or "").strip()
                        if not inst and not deg:
                            continue
                        fos = str(
                            it.get("field_of_study") or it.get("major") or it.get("field") or ""
                        ).strip()
                        s_date = _normalize_date_str(
                            it.get("start_date") or it.get("startDate") or it.get("from") or ""
                        )
                        e_date = _normalize_date_str(
                            it.get("end_date") or it.get("endDate") or it.get("to") or ""
                        )
                        edu_items.append(
                            EducationItem(
                                institution=inst,
                                degree=deg,
                                field_of_study=fos,
                                start_date=s_date,
                                end_date=e_date,
                            )
                        )
            block = EducationSectionBlock(
                id="education",
                type="education",
                title=sec.get("title") or "Edukacja",
                items=edu_items,
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("education")

        elif sec_type == "certificates":
            raw_items = sec.get("items") or []
            cert_items: list[CertificateItem] = []
            if isinstance(raw_items, list):
                for it in raw_items:
                    if isinstance(it, dict):
                        name = str(it.get("name") or it.get("title") or "").strip()
                        if not name:
                            continue
                        issuer = str(it.get("issuer") or it.get("organization") or "").strip()
                        issue_date = _normalize_date_str(
                            it.get("issue_date") or it.get("date") or ""
                        )
                        cert_items.append(
                            CertificateItem(
                                name=name,
                                issuer=issuer,
                                issue_date=issue_date,
                            )
                        )
            block = CertificatesSectionBlock(
                id="certificates",
                type="certificates",
                title=sec.get("title") or "Certyfikaty",
                items=cert_items,
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("certificates")

        elif sec_type == "languages":
            raw_items = sec.get("items") or sec.get("languages") or []
            lang_items: list[LanguageItem] = []
            if isinstance(raw_items, list):
                for it in raw_items:
                    if isinstance(it, dict):
                        lname = str(it.get("name") or it.get("language") or "").strip()
                        llevel = str(it.get("level") or it.get("proficiency") or "").strip()
                        if lname:
                            lang_items.append(
                                LanguageItem(name=lname, level=llevel or "Podstawowy")
                            )
                    elif isinstance(it, str) and it.strip():
                        lang_items.append(LanguageItem(name=it.strip(), level="Znajomość"))
            block = LanguagesSectionBlock(
                id="languages",
                type="languages",
                title=sec.get("title") or "Znajomość języków",
                items=lang_items,
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("languages")

        elif sec_type in ("trainings", "courses"):
            raw_items = sec.get("items") or sec.get("trainings") or sec.get("courses") or []
            train_items: list[TrainingItem] = []
            if isinstance(raw_items, list):
                for it in raw_items:
                    if isinstance(it, dict):
                        tname = str(it.get("name") or it.get("title") or "").strip()
                        torg = str(
                            it.get("organizer") or it.get("provider") or it.get("issuer") or ""
                        ).strip()
                        tdate = _normalize_date_str(
                            it.get("date") or it.get("completion_date") or ""
                        )
                        tdesc = str(it.get("description") or "").strip()
                        if tname:
                            train_items.append(
                                TrainingItem(
                                    name=tname,
                                    organizer=torg,
                                    date=tdate,
                                    description=tdesc,
                                )
                            )
                    elif isinstance(it, str) and it.strip():
                        train_items.append(TrainingItem(name=it.strip()))
            block = TrainingsSectionBlock(
                id="trainings",
                type="trainings",
                title=sec.get("title") or "Szkolenia",
                items=train_items,
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("trainings")

        elif sec_type == "achievements":
            raw_items = sec.get("items") or sec.get("achievements") or []
            ach_items: list[AchievementItem] = []
            if isinstance(raw_items, list):
                for it in raw_items:
                    if isinstance(it, dict):
                        atitle = str(it.get("title") or it.get("name") or "").strip()
                        aissuer = str(it.get("issuer") or it.get("organization") or "").strip()
                        adate = _normalize_date_str(it.get("date") or "")
                        adesc = str(it.get("description") or "").strip()
                        if atitle:
                            ach_items.append(
                                AchievementItem(
                                    title=atitle,
                                    issuer=aissuer,
                                    date=adate,
                                    description=adesc,
                                )
                            )
                    elif isinstance(it, str) and it.strip():
                        ach_items.append(AchievementItem(title=it.strip()))
            block = AchievementsSectionBlock(
                id="achievements",
                type="achievements",
                title=sec.get("title") or "Osiągnięcia",
                items=ach_items,
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("achievements")

        elif sec_type in ("interests", "hobbies"):
            raw_items = sec.get("items") or sec.get("interests") or sec.get("hobbies") or []
            items_list: list[str] = []
            seen_int_lower: set[str] = set()
            candidates: list[str] = []
            if isinstance(raw_items, str):
                candidates = [i.strip() for i in raw_items.split(",") if i.strip()]
            elif isinstance(raw_items, list):
                for it in raw_items:
                    if isinstance(it, str) and it.strip():
                        candidates.append(it.strip())
                    elif isinstance(it, dict):
                        val = str(it.get("name") or it.get("title") or "").strip()
                        if val:
                            candidates.append(val)
            for cand in candidates:
                c_low = cand.lower()
                if c_low not in seen_int_lower:
                    items_list.append(cand)
                    seen_int_lower.add(c_low)
            block = InterestsSectionBlock(
                id="interests",
                type="interests",
                title=sec.get("title") or "Zainteresowania",
                items=items_list[:30],
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("interests")

        elif sec_type == "clause":
            content_val = sec.get("content") or sec.get("text") or ""
            block = ClauseSectionBlock(
                id="clause",
                type="clause",
                title=sec.get("title") or "Klauzula RODO",
                content=str(content_val),
            )
            sanitized.append(block.model_dump(mode="json"))
            seen_ids.add("clause")

    # Guarantee all 11 standard sections are present
    for sec_id in STANDARD_SECTION_ORDER:
        if sec_id not in seen_ids:
            sanitized.append(copy.deepcopy(DEFAULT_SECTION_SKELETONS[sec_id]))
            seen_ids.add(sec_id)

    order_index = {sec_id: idx for idx, sec_id in enumerate(STANDARD_SECTION_ORDER)}
    sanitized.sort(key=lambda s: order_index.get(s.get("id", ""), 999))
    return sanitized


_NAME_WORD_RE = r"[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]+(?:-[A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż]+)?"
_FULL_NAME_RE = rf"{_NAME_WORD_RE}(?:[ \t]+{_NAME_WORD_RE})+"
_NON_PORTFOLIO_DOMAINS = {
    "github.com",
    "linkedin.com",
    "play.google.com",
    "apps.apple.com",
    "credly.com",
    "coursera.org",
    "udemy.com",
    "youtube.com",
    "youtu.be",
    "medium.com",
}


def _extract_contact_info_regex(text: str) -> dict[str, str | None]:
    """Extract contact information and full name deterministically using regex.

    Extracts unlabeled handles/URLs/names from header and contact segments first,
    while falling back to the full document for explicitly labeled fields
    (including Markdown bold labels such as '**Email:**' or '- **Telefon:**').
    """
    result: dict[str, str | None] = {
        "full_name": None,
        "email": None,
        "phone": None,
        "location": None,
        "github": None,
        "linkedin": None,
        "portfolio": None,
    }

    if not text or not isinstance(text, str):
        return result

    segments = _segment_raw_text(text)
    scope_parts = [
        segments[k] for k in ("header", "contact") if k in segments and segments[k].strip()
    ]
    contact_scope = "\n".join(scope_parts) if scope_parts else text

    # 1. Full name extraction (case-insensitive label, case-sensitive proper-case name)
    name_label_pattern = (
        r"(?i:(?:imi[ęe]\s+i\s+nazwisko|full\s+name|name))[*_`]*[ \t]*:[*_` \t]*("
        + _FULL_NAME_RE
        + r")"
    )
    m_name_label = re.search(name_label_pattern, contact_scope) or re.search(
        name_label_pattern, text
    )
    if m_name_label:
        result["full_name"] = m_name_label.group(1).strip()
    else:
        m_h1 = re.search(
            rf"^#\s+[*_`]*({_FULL_NAME_RE})[*_`]*",
            contact_scope,
            re.MULTILINE,
        )
        if m_h1:
            candidate_h1 = m_h1.group(1).strip()
            lower_h1 = candidate_h1.lower()
            if not any(
                term in lower_h1
                for term in [
                    "baza wiedzy",
                    "curriculum",
                    "doświadczenie",
                    "wykształcenie",
                    "edukacja",
                    "projekty",
                    "umiejętności",
                    "certyfikaty",
                    "kontakt",
                ]
            ):
                result["full_name"] = candidate_h1

    # 1b. Fallback to LinkedIn or Email name extraction within header/contact scope
    if not result["full_name"]:
        m_li = re.search(
            r"linkedin\.com/in/([a-zA-ZĄĆĘŁŃÓŚŹŻąćęłńóśźż]+)-([a-zA-ZĄĆĘŁŃÓŚŹŻąćęłńóśźż]+)(?:-[a-zA-Z0-9]+)?",
            contact_scope,
            re.IGNORECASE,
        )
        if m_li:
            fn = m_li.group(1).capitalize()
            ln = m_li.group(2).capitalize()
            result["full_name"] = f"{fn} {ln}"
        else:
            m_em = re.search(
                r"\b([a-zA-ZĄĆĘŁŃÓŚŹŻąćęłńóśźż]+)\.([a-zA-ZĄĆĘŁŃÓŚŹŻąćęłńóśźż]+)[0-9]*@[a-zA-Z0-9-]+\.",
                contact_scope,
            )
            if m_em:
                fn = m_em.group(1).capitalize()
                ln = m_em.group(2).capitalize()
                result["full_name"] = f"{fn} {ln}"

    # 2. Email extraction (labeled fallback to full text, unlabeled scope-first then full text)
    email_labeled_pattern = (
        r"(?i:(?:e-?mail|adres\s+pocztowy|mail))[*_`]*[ \t]*:[*_` \t]*"
        r"([a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+)"
    )
    m_email_labeled = re.search(email_labeled_pattern, contact_scope) or re.search(
        email_labeled_pattern, text
    )
    if m_email_labeled:
        result["email"] = m_email_labeled.group(1).strip().rstrip(".,;*_`")
    else:
        m_email = re.search(
            r"\b[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+\b", contact_scope
        ) or re.search(r"\b[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+\b", text)
        if m_email:
            result["email"] = m_email.group(0).strip().rstrip(".")

    # 3. Phone extraction
    phone_labeled_pattern = (
        r"(?i:(?:telefon\s+komórkowy|telefon|tel\.?|phone|mobile|kom\.?))"
        r"[*_`]*[ \t]*:[*_` \t]*([+\d \t().-]{7,25})"
    )
    m_phone_labeled = re.search(phone_labeled_pattern, contact_scope) or re.search(
        phone_labeled_pattern, text
    )
    if m_phone_labeled:
        raw_phone = m_phone_labeled.group(1).strip()
        cleaned_phone = re.sub(r"[^\d+]", "", raw_phone)
        if len(cleaned_phone) >= 9:
            result["phone"] = raw_phone.strip().rstrip(".,;*_`")
    else:
        m_phone_pl = re.search(
            r"(?<!\w)(?:\+48[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)?\d{3}[\s.-]?\d{3}[\s.-]?\d{3}(?!\d)",
            contact_scope,
        )
        if m_phone_pl:
            cand_phone = m_phone_pl.group(0).strip()
            digits_only = re.sub(r"\D", "", cand_phone)
            if len(digits_only) in (9, 11):
                result["phone"] = cand_phone

    # 4. GitHub extraction (labeled fallback to full text; unlabeled restricted to header/contact)
    github_labeled_pattern = (
        r"(?i:(?:github|git))[*_`]*[ \t]*:[*_` \t]*[^\n]*?"
        r"(?:https?://)?(?:www\.)?github\.com/([a-zA-Z0-9_-]+)"
    )
    m_github_labeled = re.search(github_labeled_pattern, contact_scope) or re.search(
        github_labeled_pattern, text
    )
    m_github_unlabeled = (
        None
        if m_github_labeled
        else re.search(
            r"(?:https?://)?(?:www\.)?github\.com/([a-zA-Z0-9_-]+)",
            contact_scope,
            re.IGNORECASE,
        )
    )
    m_github = m_github_labeled or m_github_unlabeled
    if m_github:
        gh_user = m_github.group(1).strip()
        if gh_user.lower() not in ("none", "null", "undefined"):
            result["github"] = f"github.com/{gh_user}"

    # 5. LinkedIn extraction (labeled fallback to full text; unlabeled restricted to header/contact)
    linkedin_labeled_pattern = (
        r"(?i:(?:linkedin|profil\s+zawodowy))[*_`]*[ \t]*:[*_` \t]*[^\n]*?"
        r"(?:https?://)?(?:www\.)?linkedin\.com/in/([a-zA-Z0-9_%-]+)"
    )
    m_linkedin_labeled = re.search(linkedin_labeled_pattern, contact_scope) or re.search(
        linkedin_labeled_pattern, text
    )
    m_linkedin_unlabeled = (
        None
        if m_linkedin_labeled
        else re.search(
            r"(?:https?://)?(?:www\.)?linkedin\.com/in/([a-zA-Z0-9_%-]+)",
            contact_scope,
            re.IGNORECASE,
        )
    )
    m_linkedin = m_linkedin_labeled or m_linkedin_unlabeled
    if m_linkedin:
        li_user = m_linkedin.group(1).strip()
        if li_user.lower() not in ("none", "null", "undefined"):
            result["linkedin"] = f"linkedin.com/in/{li_user}"

    # 6. Portfolio / Personal website extraction
    portfolio_labeled_pattern = (
        r"(?i:(?:portfolio|strona\s*www|strona|website|web|www|url))[*_`]*[ \t]*:[*_` \t]*("
        r"https?://[^\s)\]]+|[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:/[^\s)\]]*)?)"
    )
    m_port_labeled = re.search(portfolio_labeled_pattern, contact_scope) or re.search(
        portfolio_labeled_pattern, text
    )
    if m_port_labeled:
        p_val = m_port_labeled.group(1).strip().strip("*_`").rstrip(".,;)")
        if "github.com" not in p_val.lower() and "linkedin.com" not in p_val.lower():
            result["portfolio"] = p_val
    else:
        for m_port_url in re.finditer(
            r"https?://([a-zA-Z0-9_.-]+\.[a-zA-Z]{2,})(?:/[^\s)\]]*)?",
            contact_scope,
            re.IGNORECASE,
        ):
            host = m_port_url.group(1).lower()
            bare_host = host[4:] if host.startswith("www.") else host
            if bare_host in _NON_PORTFOLIO_DOMAINS or any(
                bare_host.endswith(f".{dom}") for dom in _NON_PORTFOLIO_DOMAINS
            ):
                continue
            result["portfolio"] = m_port_url.group(0).strip().rstrip(".,;)*_`")
            break

    # 7. Location extraction
    location_pattern = (
        r"(?i:(?:lokalizacja|miejsce\s+zamieszkania|miasto|location|city))"
        r"[*_`]*[ \t]*:[*_` \t]*([^\n]+)"
    )
    m_loc = re.search(location_pattern, contact_scope) or re.search(location_pattern, text)
    if m_loc:
        result["location"] = m_loc.group(1).strip().strip("*_`").rstrip(".,;")

    return result


SECTION_HEADER_MAP: dict[str, list[str]] = {
    "summary": [
        "podsumowanie zawodowe",
        "podsumowanie",
        "o mnie",
        "profil zawodowy",
        "profil",
        "bio",
        "o sobie",
        "summary",
        "professional summary",
        "about me",
        "about",
    ],
    "skills": [
        "umiejętności techniczne",
        "umiejętności",
        "kompetencje",
        "technologie",
        "narzędzia",
        "stack technologiczny",
        "stack",
        "skills",
        "technical skills",
        "competencies",
        "technologies",
        "tools",
    ],
    "experience": [
        "doświadczenie zawodowe",
        "doświadczenie",
        "historia zatrudnienia",
        "przebieg kariery",
        "praca",
        "zatrudnienie",
        "work experience",
        "professional experience",
        "experience",
        "employment history",
        "employment",
    ],
    "projects": [
        "wybrane projekty",
        "projekty",
        "portfolio",
        "realizacje",
        "twórczość",
        "selected projects",
        "projects",
        "personal projects",
    ],
    "education": [
        "historia edukacji",
        "wykształcenie",
        "edukacja",
        "studia",
        "szkoły",
        "education",
        "academic background",
        "studies",
    ],
    "certificates": [
        "uzyskane certyfikaty",
        "certyfikaty",
        "certyfikacje",
        "uprawnienia",
        "certificates",
        "certifications",
        "credentials",
    ],
    "languages": [
        "znajomość języków",
        "języki obce",
        "języki",
        "languages",
        "language skills",
        "foreign languages",
    ],
    "trainings": [
        "kursy i szkolenia",
        "szkolenia",
        "kursy",
        "warsztaty",
        "trainings",
        "courses",
        "workshops",
    ],
    "achievements": [
        "osiągnięcia",
        "sukcesy",
        "nagrody",
        "wyróżnienia",
        "achievements",
        "awards",
        "honors",
    ],
    "interests": [
        "zainteresowania",
        "hobby",
        "pasje",
        "interests",
        "hobbies",
    ],
    "clause": [
        "zgoda na przetwarzanie danych",
        "klauzula rodo",
        "klauzula",
        "rodo",
        "zgoda",
        "clause",
        "gdpr clause",
        "data protection clause",
    ],
    "contact": [
        "dane kontaktowe",
        "kontakt",
        "dane osobowe",
        "contact info",
        "contact details",
        "contact",
    ],
}


def _clean_heading_candidate(header_text: str) -> str:
    """Strip markdown formatting, leading emojis/symbols, and numbering prefixes."""
    cleaned = header_text.strip()
    cleaned = cleaned.strip("*_` \t")
    cleaned = re.sub(r"^[^\w\d]+", "", cleaned, flags=re.UNICODE)
    cleaned = cleaned.strip("*_` \t")
    cleaned = re.sub(r"^(?:\d+[\.\)]|[IVXLCDM]+[\.\)])\s*", "", cleaned)
    cleaned = re.sub(r"^[^\w\d]+", "", cleaned, flags=re.UNICODE)
    cleaned = cleaned.strip("*_`:# \t").lower()
    return cleaned


def _detect_dominant_heading_level(text: str) -> int:
    """Detect dominant markdown heading level (#, ##, or ###) for resume sections."""
    level_counts = {1: 0, 2: 0, 3: 0}
    for line in text.splitlines():
        m = re.match(r"^(#{1,3})\s+(.+)$", line.strip())
        if m:
            lvl = len(m.group(1))
            cleaned = _clean_heading_candidate(m.group(2))
            if not cleaned:
                continue
            for syns in SECTION_HEADER_MAP.values():
                if any(
                    cleaned == syn
                    or cleaned.startswith(f"{syn}:")
                    or cleaned.startswith(f"{syn} -")
                    or cleaned.startswith(f"{syn} –")
                    for syn in syns
                ):
                    level_counts[lvl] += 1
                    break
    if level_counts[1] >= 2:
        return 1
    if level_counts[2] >= 2:
        return 2
    if level_counts[3] >= 2:
        return 3
    if level_counts[1] == 1 and level_counts[2] == 0 and level_counts[3] == 0:
        return 1
    if level_counts[2] == 1 and level_counts[1] == 0 and level_counts[3] == 0:
        return 2
    if level_counts[3] == 1 and level_counts[1] == 0 and level_counts[2] == 0:
        return 3
    return 0


def _normalize_header(line: str, allowed_level: int = 1) -> str | None:
    """Classify a line as a standard section header if matched against known synonyms."""
    raw = line.strip()
    if not raw:
        return None

    header_text: str | None = None
    m_md = re.match(r"^(#{1,6})\s+(.+)$", raw)
    if m_md:
        if len(m_md.group(1)) != allowed_level:
            return None
        header_text = m_md.group(2).strip()
    else:
        # If document uses markdown headers, only headings at allowed_level can be section
        # boundaries
        if allowed_level in (1, 2, 3):
            return None

        # Fallback for plain text documents without markdown headings
        m_bold = re.match(r"^\*\*(.+?)\*\*:?$", raw)
        if m_bold:
            header_text = m_bold.group(1).strip()
        else:
            m_label = re.match(r"^([A-ZĄĆĘŁŃÓŚŹŻa-ząćęłńóśźż\s\d.-]{3,50}):?$", raw)
            if m_label and (raw.isupper() or raw.endswith(":")):
                header_text = m_label.group(1).strip()

    if not header_text:
        return None

    cleaned = _clean_heading_candidate(header_text)
    if not cleaned:
        return None

    for sec_id, synonyms in SECTION_HEADER_MAP.items():
        for syn in synonyms:
            if (
                cleaned == syn
                or cleaned.startswith(f"{syn}:")
                or cleaned.startswith(f"{syn} -")
                or cleaned.startswith(f"{syn} –")
            ):
                return sec_id

    return None


def _segment_raw_text(text: str) -> dict[str, str]:
    """Segment raw Markdown or structured text into isolated section blocks.

    Recognizes standard section headings and isolates their respective text blocks,
    preventing cross-contamination across sections during parsing.
    Unrecognized headings at the dominant markdown level isolate into `_unmapped_<slug>`.
    """
    allowed_level = _detect_dominant_heading_level(text)
    segments: dict[str, list[str]] = {}
    current_section = "header"
    segments[current_section] = []

    lines = text.splitlines()
    for line in lines:
        detected_sec = _normalize_header(line, allowed_level=allowed_level)
        if detected_sec:
            current_section = detected_sec
            if current_section not in segments:
                segments[current_section] = []
        elif allowed_level in (1, 2, 3):
            m_md = re.match(r"^(#{1,6})\s+(.+)$", line.strip())
            if m_md and len(m_md.group(1)) == allowed_level:
                cleaned_hdr = _clean_heading_candidate(m_md.group(2))
                slug = re.sub(r"[^\w]+", "_", cleaned_hdr).strip("_") or "other"
                current_section = f"_unmapped_{slug}"
                if current_section not in segments:
                    segments[current_section] = []
                continue
            segments[current_section].append(line)
        else:
            segments[current_section].append(line)

    result: dict[str, str] = {}
    for sec_id, sec_lines in segments.items():
        joined = "\n".join(sec_lines).strip()
        if joined:
            result[sec_id] = joined

    return result


_STRICT_GROUNDING_RULE = (
    "STRICT GROUNDING: Extract ONLY facts explicitly present in the input text. "
    "NEVER invent, brainstorm, or extrapolate items not written in the text. "
    "ALWAYS populate EVERY field in the JSON schema (use empty string '' or empty array [] "
    "ONLY when truly absent from the text)."
)

_DATE_PRECISION_RULE = (
    "Preserve full date precision in ISO format: convert DD.MM.YYYY "
    "(e.g. '3.09.2017', '28.05.2021') to 'YYYY-MM-DD' ('2017-09-03', '2021-05-28'), "
    "MM.YYYY to 'YYYY-MM', YYYY to 'YYYY', and ongoing/'obecnie' to 'present'. "
    "NEVER output timestamps like 'T00:00:00Z'. "
    "ALWAYS fill BOTH start_date and end_date when a range is given "
    "(e.g. '27.01.2020 - 21.02.2020' -> start_date: '2020-01-27', end_date: '2020-02-21')."
)

SECTION_MAX_TOKENS: dict[str, int] = {
    "summary": 1536,
    "skills": 3072,
    "experience": 3072,
    "projects": 4096,
    "education": 2048,
    "certificates": 2560,
    "languages": 512,
    "trainings": 2560,
    "achievements": 1536,
    "interests": 1024,
}

SECTION_PROMPTS: dict[str, str] = {
    "education": (
        "Extract ALL educational entries (universities, schools, degrees) into valid JSON "
        "matching the schema. Extract EVERY single entry.\n"
        f"{_STRICT_GROUNDING_RULE}\n{_DATE_PRECISION_RULE}\nReturn ONLY valid JSON."
    ),
    "experience": (
        "Extract ALL work experience, employment history, and internships into valid JSON "
        "matching the schema. Split descriptions/duties into 1-4 concise highlights and fill "
        "end_date when a range is given.\n"
        f"{_STRICT_GROUNDING_RULE}\n{_DATE_PRECISION_RULE}\nReturn ONLY valid JSON."
    ),
    "projects": (
        "Extract ALL technical projects (apps, repos, infrastructure, homelab, websites, systems) "
        "into valid JSON matching the schema. Extract EVERY project heading as an item. "
        "Write substantive technical descriptions (purpose, architecture, features, metrics), "
        "extract ALL mentioned technologies, URLs, and roles. "
        "NEVER place schools, certificates, or company internships into projects.\n"
        f"{_STRICT_GROUNDING_RULE}\n{_DATE_PRECISION_RULE}\nReturn ONLY valid JSON."
    ),
    "skills": (
        "Extract ALL technical and professional skills grouped logically by category into valid "
        "JSON matching the schema.\n"
        f"{_STRICT_GROUNDING_RULE}\nReturn ONLY valid JSON."
    ),
    "certificates": (
        "Extract ALL professional certificates, qualifications, and exams into valid JSON "
        "matching the schema. Extract EVERY single certificate.\n"
        f"{_STRICT_GROUNDING_RULE}\n{_DATE_PRECISION_RULE}\nReturn ONLY valid JSON."
    ),
    "languages": (
        "Extract ALL spoken/written language proficiencies into valid JSON matching the schema.\n"
        f"{_STRICT_GROUNDING_RULE}\nReturn ONLY valid JSON."
    ),
    "trainings": (
        "Extract ALL professional trainings, courses, and workshops into valid JSON matching the "
        "schema. When courses are grouped under an organizer heading, assign that organizer and "
        "exact date to EVERY course.\n"
        f"{_STRICT_GROUNDING_RULE}\n{_DATE_PRECISION_RULE}\nReturn ONLY valid JSON."
    ),
    "achievements": (
        "Extract EVERY award, laureate title, scholarship, competition result, hackathon prize, "
        "or honor into valid JSON matching the schema.\n"
        f"{_STRICT_GROUNDING_RULE}\n{_DATE_PRECISION_RULE}\nReturn ONLY valid JSON."
    ),
    "interests": (
        "Extract ONLY interests explicitly written in the text into valid JSON matching the "
        "schema. Put ONLY concise topic tags in 'items' (max 30, no narrative sentences). "
        "NEVER invent hobbies.\n"
        f"{_STRICT_GROUNDING_RULE}\nReturn ONLY valid JSON."
    ),
    "summary": (
        "Extract candidate bio or professional summary into valid JSON matching the schema.\n"
        f"{_STRICT_GROUNDING_RULE}\nReturn ONLY valid JSON."
    ),
}

LIGHT_SECTION_IDS: tuple[str, ...] = (
    "education",
    "certificates",
    "languages",
    "trainings",
    "achievements",
    "interests",
)

LIGHT_SECTIONS_BATCH_PROMPT = (
    "Extract ALL candidate entries from the provided labeled sections (education, certificates, "
    "languages, trainings, achievements, interests) into valid JSON matching the schema. "
    "Leave arrays empty for sections not present in the input. Propagate organizer headings to "
    "all trainings under them. NEVER invent hobbies or missing entries.\n"
    f"{_STRICT_GROUNDING_RULE}\n{_DATE_PRECISION_RULE}\nReturn ONLY valid JSON."
)


_SCHOOL_TERMS = [
    "politechnika",
    "uniwersytet",
    "zespół szkół",
    "technikum",
    "akademia",
    "szkoła główna",
    "uczelnia",
    "liceum",
    "university",
    "college",
    "institute of technology",
]


def _is_education_entry(it: dict[str, Any]) -> bool:
    """Check if a project entry actually describes an educational background/degree."""
    if it.get("url") or (isinstance(it.get("technologies"), list) and len(it["technologies"]) > 0):
        return False

    name = str(it.get("name") or "").strip().lower()
    role = str(it.get("role") or "").strip().lower()
    desc = str(it.get("description") or "").strip().lower()
    combined = f"{name} {role} {desc}"

    software_terms = [
        "aplikacja",
        "app",
        "platforma",
        "platform",
        "system monitorowania",
        "system zarządzania",
        "bot",
        "serwis",
        "portal",
        "homelab",
        "klaster",
        "biblioteka",
        "library",
        "narzędzie",
        "tool",
        "dashboard",
        "sklep",
        "gra",
        "game",
        "tracker",
        "planer",
        "generator",
        "silnik",
        "engine",
        "plan zajęć",
        "zajęciach",
        "projekt ",
    ]
    if any(term in name for term in software_terms):
        return False

    if any(term in name for term in _SCHOOL_TERMS):
        return True

    degree_name_terms = [
        "studia",
        "studia inżynierskie",
        "studia magisterskie",
        "studia licencjackie",
        "inżynier informatyki",
        "magister informatyki",
        "licencjat informatyki",
        "bachelor",
        "master",
    ]
    if any(name.startswith(term) or name == term for term in degree_name_terms):
        return True

    degree_role_terms = [
        "inżynier",
        "magister",
        "licencjat",
        "technik",
        "student",
        "doktorant",
        "absolwent",
    ]
    if any(role.startswith(term) for term in degree_role_terms) and any(
        term in combined for term in _SCHOOL_TERMS
    ):
        return True

    return False


def _is_certificate_entry(it: dict[str, Any]) -> bool:
    """Check if a project entry actually describes a certification or exam."""
    name = str(it.get("name") or "").strip().lower()
    role = str(it.get("role") or "").strip().lower()
    desc = str(it.get("description") or "").strip().lower()
    combined = f"{name} {role} {desc}"

    cert_terms = [
        "certyfikat",
        "certificate",
        "ccna",
        "cisco",
        "oke kraków",
        "oke ",
        "aws certified",
        "google cloud certified",
        "cka:",
        "ckad",
        "rhcsa",
        "azure certified",
        "microsoft certified",
        "comptia",
        "kwalifikacja",
        "kwalifikacje",
        "egzamin zawodowy",
    ]
    if any(
        term in name
        for term in [
            "certyfikat",
            "ccna",
            "oke",
            "aws certified",
            "google cloud certified",
            "azure certified",
            "cka",
            "ckad",
            "rhcsa",
            "kwalifikacj",
        ]
    ):
        return True

    if any(term in combined for term in cert_terms) and any(
        issuer in combined
        for issuer in [
            "cisco",
            "google",
            "amazon",
            "aws",
            "oke",
            "linux foundation",
            "red hat",
            "microsoft",
        ]
    ):
        return True

    return False


def _is_experience_entry(it: dict[str, Any]) -> bool:
    """Check if a project entry actually describes an employment internship or job role."""
    if it.get("url"):
        return False

    name = str(it.get("name") or "").strip().lower()
    role = str(it.get("role") or "").strip().lower()
    desc = str(it.get("description") or "").strip().lower()
    combined = f"{name} {role} {desc}"

    if any(kw in role for kw in ["praktykant", "stażysta", "staż", "intern"]):
        return True

    role_keywords = [
        "developer",
        "engineer",
        "specjalista",
        "administrator",
        "architect",
        "analyst",
        "consultant",
        "inżynier",
        "programista",
    ]
    company_suffixes = [
        "systems",
        "solutions",
        "sp. z o.o.",
        "sp z o.o.",
        "s.a.",
        "inc.",
        "ltd",
        "gmbh",
        "llc",
        "labs",
        "software house",
        "firma",
    ]
    if any(kw in role for kw in role_keywords) and any(co in combined for co in company_suffixes):
        return True

    return False


def _proj_to_education(it: dict[str, Any]) -> dict[str, Any]:
    """Convert a misplaced project dict to an EducationItem compliant dict."""
    name = str(it.get("name") or "").strip()
    role = str(it.get("role") or "").strip()
    desc = str(it.get("description") or "").strip()
    s_date = str(it.get("start_date") or "").strip()
    e_date = str(it.get("end_date") or "").strip()

    institution = name
    if not any(term in name.lower() for term in _SCHOOL_TERMS):
        m_inst = re.search(
            r"((?:Politechnika|Uniwersytet|Akademia|Szkoła\s+Główna|Zespół\s+Szkół|Technikum|Liceum)"
            r"(?:\s+[A-ZĄĆĘŁŃÓŚŹŻa-ząćęłńóśźż0-9.-]+){0,6})",
            desc,
        )
        if m_inst:
            institution = m_inst.group(1).strip(" .,;")

    degree = role
    if not degree or degree.lower() in ["twórca", "autor", "student", "specjalista", ""]:
        combined_text = f"{name} {desc}".lower()
        if "magister" in combined_text:
            degree = "Magister Inżynier"
        elif "inżynier" in combined_text:
            degree = "Inżynier"
        elif "technik" in combined_text:
            degree = "Technik Informatyk"
        else:
            degree = "Wykształcenie wyższe"

    field_of_study = "Informatyka" if "informatyk" in f"{name} {role} {desc}".lower() else ""

    return {
        "institution": institution,
        "degree": degree,
        "field_of_study": field_of_study,
        "start_date": s_date,
        "end_date": e_date,
    }


def _proj_to_certificate(it: dict[str, Any]) -> dict[str, Any]:
    """Convert a misplaced project dict to a CertificateItem compliant dict."""
    name = str(it.get("name") or "").strip()
    role = str(it.get("role") or "").strip()
    desc = str(it.get("description") or "").strip()
    s_date = str(it.get("start_date") or "").strip()
    e_date = str(it.get("end_date") or "").strip()

    issuer = role
    combined = f"{name} {role} {desc}".lower()
    if "cisco" in combined:
        issuer = "Cisco Networking Academy"
    elif "oke" in combined:
        issuer = "OKE Kraków"
    elif "google" in combined:
        issuer = "Google Cloud"
    elif "aws" in combined or "amazon" in combined:
        issuer = "Amazon Web Services"

    return {
        "name": name,
        "issuer": issuer,
        "issue_date": s_date or e_date,
    }


def _proj_to_experience(it: dict[str, Any]) -> dict[str, Any]:
    """Convert a misplaced project dict to an ExperienceItem compliant dict."""
    name = str(it.get("name") or "").strip()
    role = str(it.get("role") or "").strip()
    desc = str(it.get("description") or "").strip()
    s_date = str(it.get("start_date") or "").strip()
    e_date = str(it.get("end_date") or "").strip()

    combined = f"{name} {role} {desc}".lower()
    company = name
    if not company or any(kw in company.lower() for kw in ["praktyk", "staż", "intern"]):
        m_comp = re.search(
            r"(?:w|at|dla|for)\s+(?:firmie\s+)?([A-ZĄĆĘŁŃÓŚŹŻ][^\n,.;()]{1,60})",
            f"{name} {desc}",
        )
        if m_comp:
            company = m_comp.group(1).strip()

    role_lower = role.lower()
    if role and role_lower not in ("twórca", "autor", "współtwórca"):
        position = role
    elif "praktyk" in combined:
        position = "Praktykant"
    elif "staż" in combined:
        position = "Stażysta"
    else:
        position = "Specjalista"

    highlights = [desc] if desc else []

    return {
        "position": position,
        "company": company,
        "location": "",
        "start_date": s_date,
        "end_date": e_date,
        "highlights": highlights,
    }


def _enforce_cross_section_guardrails(
    sections: list[dict[str, Any]],
    contact_info: dict[str, Any],
    raw_text: str,
    relocate_projects: bool = True,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Heuristic safety net enforcing section boundaries and backfilling contacts.

    Detects if any entry inside `projects` actually describes an education institution,
    certification, or employment internship, and safely relocates it to the
    appropriate section when `relocate_projects` is True. Also backfills missing
    contact information from regex extraction.
    """
    regex_contacts = _extract_contact_info_regex(raw_text)
    for key in ["email", "phone", "location", "github", "linkedin", "portfolio"]:
        if not contact_info.get(key) and regex_contacts.get(key):
            contact_info[key] = regex_contacts[key]

    if not relocate_projects:
        return _sanitize_parsed_sections(sections), contact_info

    sec_map: dict[str, dict[str, Any]] = {
        s["id"]: s for s in sections if isinstance(s, dict) and "id" in s
    }

    for target_id in ("projects", "education", "certificates", "experience"):
        if target_id not in sec_map:
            sec_map[target_id] = copy.deepcopy(DEFAULT_SECTION_SKELETONS[target_id])
            sections.append(sec_map[target_id])

    proj_sec = sec_map.get("projects")
    if not proj_sec or not isinstance(proj_sec.get("items"), list):
        return _sanitize_parsed_sections(sections), contact_info

    edu_sec = sec_map["education"]
    cert_sec = sec_map["certificates"]
    exp_sec = sec_map["experience"]

    edu_items = edu_sec.setdefault("items", [])
    cert_items = cert_sec.setdefault("items", [])
    exp_items = exp_sec.setdefault("items", [])

    existing_edu_keys = {
        (
            str(it.get("institution", "")).strip().lower(),
            str(it.get("degree", "")).strip().lower(),
        )
        for it in edu_items
        if isinstance(it, dict)
    }
    existing_cert_keys = {
        str(it.get("name", "")).strip().lower() for it in cert_items if isinstance(it, dict)
    }
    existing_exp_keys = {
        (
            str(it.get("company", "")).strip().lower(),
            str(it.get("position", "")).strip().lower(),
        )
        for it in exp_items
        if isinstance(it, dict)
    }

    remaining_projects: list[dict[str, Any]] = []

    for it in proj_sec["items"]:
        if not isinstance(it, dict):
            continue

        if _is_education_entry(it):
            edu_item = _proj_to_education(it)
            key = (
                str(edu_item.get("institution", "")).strip().lower(),
                str(edu_item.get("degree", "")).strip().lower(),
            )
            if key != ("", "") and key not in existing_edu_keys:
                edu_items.append(edu_item)
                existing_edu_keys.add(key)
            continue

        if _is_certificate_entry(it):
            cert_item = _proj_to_certificate(it)
            key = str(cert_item.get("name", "")).strip().lower()
            if key and key not in existing_cert_keys:
                cert_items.append(cert_item)
                existing_cert_keys.add(key)
            continue

        if _is_experience_entry(it):
            exp_item = _proj_to_experience(it)
            key = (
                str(exp_item.get("company", "")).strip().lower(),
                str(exp_item.get("position", "")).strip().lower(),
            )
            if key != ("", "") and key not in existing_exp_keys:
                exp_items.append(exp_item)
                existing_exp_keys.add(key)
            continue

        remaining_projects.append(it)

    proj_sec["items"] = remaining_projects

    sanitized = _sanitize_parsed_sections(sections)
    return sanitized, contact_info


SECTION_OUTPUT_MODELS: dict[str, type[BaseModel]] = {
    "summary": SummarySectionLLMOutput,
    "skills": SkillsSectionLLMOutput,
    "experience": ExperienceSectionLLMOutput,
    "projects": ProjectsSectionLLMOutput,
    "education": EducationSectionLLMOutput,
    "certificates": CertificatesSectionLLMOutput,
    "languages": LanguagesSectionLLMOutput,
    "trainings": TrainingsSectionLLMOutput,
    "achievements": AchievementsSectionLLMOutput,
    "interests": InterestsSectionLLMOutput,
}


def _normalize_default_sections(raw_defaults: Any) -> list[dict[str, str]]:
    """Normalize default_sections into a list of {'id': ..., 'mode': ...} dicts."""
    if not isinstance(raw_defaults, list) or not raw_defaults:
        return copy.deepcopy(DEFAULT_SECTION_CONFIGS)
    normalized: list[dict[str, str]] = []
    for item in raw_defaults:
        if isinstance(item, str) and item.strip():
            normalized.append({"id": item.strip(), "mode": "ai"})
        elif isinstance(item, dict) and item.get("id"):
            mode_val = str(item.get("mode") or "ai")
            if mode_val not in ("off", "raw", "ai"):
                mode_val = "ai"
            normalized.append({"id": str(item["id"]), "mode": mode_val})
        elif hasattr(item, "model_dump"):
            dumped = item.model_dump(mode="json")
            if dumped.get("id"):
                mode_val = str(dumped.get("mode") or "ai")
                if mode_val not in ("off", "raw", "ai"):
                    mode_val = "ai"
                normalized.append({"id": str(dumped["id"]), "mode": mode_val})
    return normalized if normalized else copy.deepcopy(DEFAULT_SECTION_CONFIGS)


def _merge_str_list(existing: list[Any], additions: list[Any]) -> list[str]:
    """Append unique non-empty strings using case-insensitive deduplication."""
    merged = [str(x).strip() for x in existing if str(x).strip()]
    seen_lower = {x.lower() for x in merged}
    for item in additions:
        val = str(item).strip()
        if val and val.lower() not in seen_lower:
            merged.append(val)
            seen_lower.add(val.lower())
    return merged


def _enrich_existing_item(
    existing_item: dict[str, Any],
    new_item: dict[str, Any],
    scalar_fields: tuple[str, ...],
    list_fields: tuple[str, ...] = (),
) -> None:
    """Fill empty scalar fields and append unique entries to list fields on a matched item."""
    for field in scalar_fields:
        curr_val = str(existing_item.get(field) or "").strip()
        new_val = str(new_item.get(field) or "").strip()
        if not curr_val and new_val:
            existing_item[field] = new_val
    for field in list_fields:
        new_list = new_item.get(field)
        if isinstance(new_list, list) and new_list:
            curr_list = existing_item.get(field)
            base_list = curr_list if isinstance(curr_list, list) else []
            existing_item[field] = _merge_str_list(base_list, new_list)


def _merge_keyed_items(
    curr_sec: dict[str, Any],
    new_items: list[dict[str, Any]],
    *,
    key_fields: tuple[str, ...],
    scalar_fields: tuple[str, ...],
    list_fields: tuple[str, ...] = (),
) -> None:
    """Merge new section items into existing list, enriching duplicates instead of discarding."""
    if not new_items:
        return
    curr_items = curr_sec.setdefault("items", [])
    item_map: dict[tuple[str, ...], dict[str, Any]] = {}
    for it in curr_items:
        if isinstance(it, dict):
            key = tuple(str(it.get(k, "")).strip().lower() for k in key_fields)
            if any(key):
                item_map[key] = it

    for new_item in new_items:
        if not isinstance(new_item, dict):
            continue
        key = tuple(str(new_item.get(k, "")).strip().lower() for k in key_fields)
        if not any(key):
            continue
        if key in item_map:
            _enrich_existing_item(item_map[key], new_item, scalar_fields, list_fields)
        else:
            curr_items.append(new_item)
            item_map[key] = new_item


_MERGE_SECTION_SPECS: dict[str, tuple[tuple[str, ...], tuple[str, ...], tuple[str, ...]]] = {
    "experience": (
        ("company", "position"),
        ("location", "start_date", "end_date"),
        ("highlights",),
    ),
    "projects": (
        ("name",),
        ("role", "url", "start_date", "end_date", "description"),
        ("technologies",),
    ),
    "education": (
        ("institution", "degree"),
        ("field_of_study", "start_date", "end_date"),
        (),
    ),
    "certificates": (
        ("name",),
        ("issuer", "issue_date"),
        (),
    ),
    "languages": (
        ("name",),
        ("level",),
        (),
    ),
    "trainings": (
        ("name",),
        ("organizer", "date", "description"),
        (),
    ),
    "achievements": (
        ("title",),
        ("issuer", "date", "description"),
        (),
    ),
}


def _split_individual_project_blocks(sec_text: str) -> list[str]:
    """Split a projects section into individual project blocks by top-level Markdown heading."""
    if not sec_text or not sec_text.strip():
        return []

    lines = sec_text.splitlines()
    found_levels: set[int] = set()
    in_fence = False
    fence_char = ""

    for line in lines:
        stripped = line.lstrip()
        if not in_fence:
            m_open = re.match(r"^(```+|~~~+)", stripped)
            if m_open:
                in_fence = True
                fence_char = m_open.group(1)[0]
                continue
        else:
            if stripped.startswith(fence_char * 3) and stripped.strip(fence_char + " \t\r\n") == "":
                in_fence = False
                fence_char = ""
            continue

        m_hdr = re.match(r"^(#{1,3})\s+.+$", line.strip())
        if m_hdr:
            found_levels.add(len(m_hdr.group(1)))

    if 2 in found_levels:
        top_level = 2
    elif 3 in found_levels:
        top_level = 3
    elif 1 in found_levels:
        top_level = 1
    else:
        return [sec_text.strip()]

    heading_re = re.compile(rf"^#{{{top_level}}}\s+.+$")
    preamble: list[str] = []
    blocks: list[list[str]] = []
    in_fence = False
    fence_char = ""

    for line in lines:
        stripped = line.lstrip()
        if not in_fence:
            m_open = re.match(r"^(```+|~~~+)", stripped)
            if m_open:
                in_fence = True
                fence_char = m_open.group(1)[0]
                if blocks:
                    blocks[-1].append(line)
                else:
                    preamble.append(line)
                continue
        else:
            if stripped.startswith(fence_char * 3) and stripped.strip(fence_char + " \t\r\n") == "":
                in_fence = False
                fence_char = ""
            if blocks:
                blocks[-1].append(line)
            else:
                preamble.append(line)
            continue

        if heading_re.match(line.strip()):
            blocks.append([line])
        elif blocks:
            blocks[-1].append(line)
        else:
            preamble.append(line)

    if not blocks:
        return [sec_text.strip()]

    preamble_text = "\n".join(preamble).strip()
    result_blocks = ["\n".join(b).strip() for b in blocks if "\n".join(b).strip()]
    if preamble_text and result_blocks:
        result_blocks[0] = f"{preamble_text}\n\n{result_blocks[0]}"
    return result_blocks


def _split_projects_into_chunks(
    sec_text: str,
    *,
    small_section_threshold: int = 2500,
    max_chunk_chars: int = 3000,
    huge_block_threshold: int = 1500,
    max_blocks_per_batch: int = 3,
) -> list[str]:
    """Group individual project blocks into ordered batches for large projects sections."""
    if not sec_text or not sec_text.strip():
        return []

    blocks = _split_individual_project_blocks(sec_text)
    if len(blocks) < 2 or (
        len(sec_text) <= small_section_threshold and len(blocks) <= max_blocks_per_batch
    ):
        return [sec_text]

    batches: list[list[str]] = []
    current_batch: list[str] = []
    current_len = 0

    for block in blocks:
        block_len = len(block)
        if block_len > huge_block_threshold:
            if current_batch:
                batches.append(current_batch)
                current_batch = []
                current_len = 0
            batches.append([block])
            continue

        projected_len = current_len + (2 if current_batch else 0) + block_len
        if current_batch and (
            len(current_batch) >= max_blocks_per_batch or projected_len > max_chunk_chars
        ):
            batches.append(current_batch)
            current_batch = [block]
            current_len = block_len
        else:
            current_batch.append(block)
            current_len = projected_len

    if current_batch:
        batches.append(current_batch)

    return ["\n\n".join(batch) for batch in batches]


_LANG_LINE_RE = re.compile(
    r"^(?:[-*•]\s*)?(?:\*\*)?([A-ZĄĆĘŁŃÓŚŹŻa-ząćęłńóśźż][A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż\s]{1,28})(?:\*\*)?"
    r"\s*(?::|[-–—])\s*(.+)$"
)
_LANG_PAREN_RE = re.compile(
    r"^(?:[-*•]\s*)?(?:\*\*)?([A-ZĄĆĘŁŃÓŚŹŻa-ząćęłńóśźż][A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż\s]{1,28})(?:\*\*)?"
    r"\s*\(([^()]{1,40})\)\s*$"
)


def _parse_languages_deterministic(sec_text: str) -> list[dict[str, str]] | None:
    """Deterministically parse simple bullet/line language lists without invoking LLM."""
    if not sec_text or not sec_text.strip():
        return None
    lines = [line.strip() for line in sec_text.splitlines() if line.strip()]
    if not lines or len(lines) > 12:
        return None

    items: list[dict[str, str]] = []
    for line in lines:
        if len(line) > 85 or line.startswith("#"):
            return None
        match = _LANG_LINE_RE.match(line) or _LANG_PAREN_RE.match(line)
        if not match:
            return None
        name = match.group(1).strip(" *_`")
        level = match.group(2).strip(" *_`.,;")
        if not name or not level or len(name.split()) > 3 or len(level) > 50:
            return None
        items.append({"name": name, "level": level})

    return items if items else None


def _strip_section_body(full_text: str, section_body: str) -> str:
    """Remove an already-extracted section body from prompt text to save tokens."""
    if not section_body or section_body not in full_text:
        return full_text
    return full_text.replace(section_body, "", 1).strip()


_SINGLE_PASS_MAX_CHARS = 35_000
_SINGLE_PASS_MAX_PROJECTS_CHARS = 18_000
_MIN_SINGLE_PASS_CONTEXT_WINDOW = 32_768


def _extract_project_url_from_block(block_text: str) -> str | None:
    """Extract an explicit repository or live demo URL from a project markdown block."""
    raw_urls = re.findall(r"https?://[^\s)\]>\"'`]+", block_text)
    cleaned_urls = [u.rstrip(".,;*_`") for u in raw_urls if u.rstrip(".,;*_`")]
    if not cleaned_urls:
        return None
    preferred_hosts = (
        "github.com",
        "gitlab.com",
        "bitbucket.org",
        "play.google.com",
        "apps.apple.com",
    )
    for url in cleaned_urls:
        if any(host in url.lower() for host in preferred_hosts):
            return url
    return cleaned_urls[0]


def _backfill_project_urls(chunk_text: str, items: list[Any]) -> None:
    """Deterministically backfill missing project URLs from source markdown blocks."""
    dict_items = [it for it in items if isinstance(it, dict)]
    if not dict_items:
        return

    sub_blocks = _split_individual_project_blocks(chunk_text)
    if len(sub_blocks) <= 1:
        url = _extract_project_url_from_block(chunk_text)
        if url and not str(dict_items[0].get("url") or "").strip():
            dict_items[0]["url"] = url
        return

    for idx, sub_block in enumerate(sub_blocks):
        url = _extract_project_url_from_block(sub_block)
        if not url:
            continue

        heading_title = ""
        for line in sub_block.splitlines():
            m_hdr = re.match(r"^#{1,3}\s+(.+)$", line.strip())
            if m_hdr:
                heading_title = _clean_heading_candidate(m_hdr.group(1))
                break

        matched_item: dict[str, Any] | None = None
        if heading_title:
            for it in dict_items:
                item_name = str(it.get("name") or "").strip().lower()
                if not item_name:
                    continue
                if (
                    item_name == heading_title
                    or item_name in heading_title
                    or heading_title in item_name
                ):
                    matched_item = it
                    break

        if matched_item is None and len(sub_blocks) == len(dict_items):
            matched_item = dict_items[idx]

        if matched_item is not None and not str(matched_item.get("url") or "").strip():
            matched_item["url"] = url


class CandidateParser:
    """Service handling candidate profile reset and AI extraction / merging."""

    @staticmethod
    async def get_or_create_candidate(db: AsyncSession) -> CandidateProfile:
        """Fetch singleton candidate profile or initialize baseline."""
        stmt = select(CandidateProfile).limit(1)
        result = await db.execute(stmt)
        candidate = result.scalar_one_or_none()

        if not candidate:
            default_data = copy.deepcopy(DEFAULT_CANDIDATE_DATA)
            candidate = CandidateProfile(
                id=uuid.uuid4(),
                full_name=default_data["full_name"],
                contact_info=default_data["contact_info"],
                sections=default_data["sections"],
                default_sections=default_data["default_sections"],
            )
            db.add(candidate)
            await db.commit()
            await db.refresh(candidate)

        return candidate

    @staticmethod
    async def reset_to_default(db: AsyncSession) -> CandidateProfile:
        """Reset candidate profile to baseline default data."""
        stmt = select(CandidateProfile).limit(1)
        result = await db.execute(stmt)
        candidate = result.scalar_one_or_none()

        default_data = copy.deepcopy(DEFAULT_CANDIDATE_DATA)

        if not candidate:
            candidate = CandidateProfile(
                id=uuid.uuid4(),
                full_name=default_data["full_name"],
                contact_info=default_data["contact_info"],
                sections=default_data["sections"],
                default_sections=default_data["default_sections"],
            )
            db.add(candidate)
        else:
            candidate.full_name = default_data["full_name"]
            candidate.contact_info = default_data["contact_info"]
            candidate.sections = default_data["sections"]
            candidate.default_sections = default_data["default_sections"]
            flag_modified(candidate, "contact_info")
            flag_modified(candidate, "sections")
            flag_modified(candidate, "default_sections")

        await db.commit()
        await db.refresh(candidate)
        logger.info("Candidate profile reset to default successfully")
        return candidate

    @classmethod
    async def _parse_segmented_sections(
        cls,
        segments: dict[str, str],
        request: CandidateAIFillRequest,
    ) -> tuple[list[dict[str, Any]], str | None]:
        """Parse segmented sections using batched light-section calls and fast-path heuristics.

        Used as an adaptive fallback for small-context local models (< 32k tokens).
        """
        raw_sections: list[dict[str, Any]] = []
        extracted_name: str | None = None

        provider_arg = None if request.llm_provider == "default" else request.llm_provider

        # Check header text for candidate name
        header_text = segments.get("header", "")
        if header_text:
            m_h1 = re.search(
                rf"^#\s+[*_`]*({_FULL_NAME_RE})[*_`]*",
                header_text,
                re.MULTILINE,
            )
            if m_h1:
                extracted_name = m_h1.group(1).strip()

        # Fast-path 1: RODO clause
        if "clause" in segments:
            clause_text = segments["clause"].strip()
            clause_clean = re.sub(r"^[-*•]\s*", "", clause_text).strip()
            raw_sections.append(
                {
                    "id": "clause",
                    "type": "clause",
                    "title": "Klauzula RODO",
                    "content": clause_clean,
                }
            )

        # Fast-path 2: Summary if contains blockquote or simple narrative
        if "summary" in segments:
            sum_text = segments["summary"].strip()
            quote_lines = [
                re.sub(r"^>\s*", "", line).strip()
                for line in sum_text.splitlines()
                if line.strip().startswith(">")
            ]
            extracted_quote = " ".join(line for line in quote_lines if line).strip()
            if extracted_quote and len(extracted_quote) > 30:
                raw_sections.append(
                    {
                        "id": "summary",
                        "type": "summary",
                        "title": "O mnie",
                        "content": extracted_quote,
                    }
                )
            elif not re.search(r"^[-*•]\s+", sum_text, re.MULTILINE):
                raw_sections.append(
                    {
                        "id": "summary",
                        "type": "summary",
                        "title": "O mnie",
                        "content": sum_text,
                    }
                )

        # Fast-path 3: Simple bulleted languages list
        if "languages" in segments:
            det_langs = _parse_languages_deterministic(segments["languages"])
            if det_langs:
                raw_sections.append(
                    {
                        "id": "languages",
                        "type": "languages",
                        "title": "Znajomość języków",
                        "items": det_langs,
                    }
                )

        # Structured sections to extract via LLM prompts
        parsed_ids = {s["id"] for s in raw_sections}
        sections_to_query = [
            sec_id
            for sec_id in segments
            if sec_id in SECTION_PROMPTS and sec_id not in parsed_ids and segments[sec_id].strip()
        ]
        failed_sections: dict[str, str] = {}

        async def _call_section_llm(
            sec_id: str,
            sec_text: str,
            failure_key: str,
        ) -> list[dict[str, Any]] | None:
            if sec_id == "_light_batch":
                prompt = LIGHT_SECTIONS_BATCH_PROMPT
                response_schema = build_strict_llm_schema(CandidateLightSectionsLLMOutput)
                section_max_tokens = 4096
            else:
                prompt = SECTION_PROMPTS[sec_id]
                output_model = SECTION_OUTPUT_MODELS.get(sec_id)
                response_schema = (
                    build_strict_llm_schema(output_model) if output_model is not None else None
                )
                section_max_tokens = SECTION_MAX_TOKENS.get(sec_id, 4096)

            section_timeout = 90.0 if request.enable_thinking is not True else None

            last_err: Exception | None = None
            for attempt in range(2):
                try:
                    res = await llm_client.generate_json(
                        system_prompt=prompt,
                        user_prompt=sec_text,
                        provider=provider_arg,
                        model=request.llm_model,
                        api_key=request.api_key,
                        enable_thinking=request.enable_thinking,
                        context_window=request.context_window,
                        max_tokens=section_max_tokens,
                        timeout=section_timeout,
                        task="knowledge_base_parsing",
                        response_schema=response_schema,
                        ai_model_id=request.ai_model_id,
                    )
                    if not isinstance(res, (dict, list)):
                        raise ValueError(f"Nieoczekiwany typ odpowiedzi AI dla sekcji '{sec_id}'.")

                    if sec_id == "_light_batch":
                        if not isinstance(res, dict):
                            raise ValueError("Nieoczekiwany typ odpowiedzi AI dla paczki sekcji.")
                        return _extract_raw_sections(res)

                    if isinstance(res, list):
                        return [{"id": sec_id, "type": sec_id, "items": res}]

                    sec_dict = dict(res)
                    sec_dict.setdefault("id", sec_id)
                    sec_dict.setdefault("type", sec_id)
                    return [sec_dict]
                except Exception as err:
                    last_err = err
                    if attempt == 0:
                        logger.warning(
                            "LLM extraction failed for section '%s' (attempt 1), retrying once: %s",
                            failure_key,
                            err,
                        )
                    else:
                        logger.warning(
                            "LLM extraction failed for section '%s' after retry: %s",
                            failure_key,
                            err,
                        )

            failed_sections[failure_key] = str(last_err) if last_err else "Nieznany błąd ekstrakcji"
            return None

        if sections_to_query:
            if provider_arg in ("gemini", "openai", "openrouter", "api"):
                concurrency_limit = 3
            elif provider_arg is None:
                runtime_cfg = await llm_client._resolve_runtime_config(
                    task="knowledge_base_parsing"
                )
                concurrency_limit = 3 if runtime_cfg.get("routing_mode") == "cloud" else 1
            else:
                concurrency_limit = 1

            sem = asyncio.Semaphore(concurrency_limit)

            # Group lightweight sections into 1 combined call to reduce prompt & thinking overhead
            light_present = [s for s in sections_to_query if s in LIGHT_SECTION_IDS]
            heavy_present = [s for s in sections_to_query if s not in LIGHT_SECTION_IDS]

            call_specs: list[tuple[str, int | None, str, str]] = []
            if len(light_present) >= 2:
                combined_light_text = "\n\n".join(
                    f"## {sec_id}\n{segments[sec_id]}" for sec_id in light_present
                )
                call_specs.append(
                    ("_light_batch", None, "light_sections_batch", combined_light_text)
                )
            else:
                heavy_present = light_present + heavy_present

            for sec_id in heavy_present:
                if sec_id == "projects":
                    project_chunks = _split_projects_into_chunks(segments["projects"])
                    if len(project_chunks) > 1:
                        for idx, chunk_text in enumerate(project_chunks):
                            call_specs.append(
                                ("projects", idx, f"projects_chunk_{idx + 1}", chunk_text)
                            )
                    elif len(project_chunks) == 1:
                        call_specs.append(("projects", None, "projects", project_chunks[0]))
                else:
                    call_specs.append((sec_id, None, sec_id, segments[sec_id]))

            async def _throttled_call(
                s_id: str,
                text_payload: str,
                failure_key: str,
            ) -> list[dict[str, Any]] | None:
                async with sem:
                    return await _call_section_llm(s_id, text_payload, failure_key)

            tasks = [
                _throttled_call(sec_id, text_payload, failure_key)
                for sec_id, _chunk_idx, failure_key, text_payload in call_specs
            ]
            results = await asyncio.gather(*tasks, return_exceptions=True)

            chunked_project_results: list[tuple[int, str, dict[str, Any]]] = []
            for (sec_id, chunk_idx, failure_key, text_payload), res in zip(
                call_specs, results, strict=True
            ):
                if isinstance(res, list):
                    for sec_obj in res:
                        if not isinstance(sec_obj, dict) or "id" not in sec_obj:
                            continue
                        if sec_id == "projects":
                            items = sec_obj.get("items")
                            if isinstance(items, list):
                                _backfill_project_urls(text_payload, items)
                            if chunk_idx is not None:
                                chunked_project_results.append((chunk_idx, text_payload, sec_obj))
                                continue
                        raw_sections.append(sec_obj)
                elif isinstance(res, Exception):
                    logger.warning("Section extraction task error for '%s': %s", failure_key, res)
                    failed_sections.setdefault(failure_key, str(res))

            if chunked_project_results:
                chunked_project_results.sort(key=lambda entry: entry[0])
                combined_project_items: list[Any] = []
                for _idx, _text, chunk_res in chunked_project_results:
                    chunk_items = chunk_res.get("items")
                    if isinstance(chunk_items, list):
                        combined_project_items.extend(chunk_items)
                raw_sections.append(
                    {
                        "id": "projects",
                        "type": "projects",
                        "items": combined_project_items,
                    }
                )

            if call_specs and len(failed_sections) == len(call_specs):
                details = "; ".join(f"{k}: {v}" for k, v in failed_sections.items())
                raise RuntimeError(
                    f"Wszystkie wywołania AI dla segmentów profilu zakończyły się błędem: {details}"
                )

            if request.mode == "replace" and failed_sections:
                details = "; ".join(f"{k}: {v}" for k, v in failed_sections.items())
                raise RuntimeError(
                    "Nie udało się przetworzyć części sekcji w trybie replace "
                    f"({details}). Istniejące dane profilu zostały zachowane."
                )

        return raw_sections, extracted_name

    @classmethod
    async def _parse_single_pass(
        cls,
        cleaned_text: str,
        segments: dict[str, str],
        request: CandidateAIFillRequest,
        *,
        exclude_projects: bool = False,
    ) -> tuple[list[dict[str, Any]], str | None, dict[str, Any]]:
        """Execute a single flat-schema LLM call for the entire candidate document."""
        provider_arg = None if request.llm_provider == "default" else request.llm_provider

        prompt_text = cleaned_text
        fast_clause: dict[str, Any] | None = None
        if "clause" in segments and segments["clause"].strip():
            clause_clean = re.sub(r"^[-*•]\s*", "", segments["clause"].strip()).strip()
            fast_clause = {
                "id": "clause",
                "type": "clause",
                "title": "Klauzula RODO",
                "content": clause_clean,
            }
            prompt_text = _strip_section_body(prompt_text, segments["clause"])

        if exclude_projects and "projects" in segments and segments["projects"].strip():
            prompt_text = _strip_section_body(prompt_text, segments["projects"])

        parsed_data = await llm_client.generate_json(
            system_prompt=CANDIDATE_PARSER_SYSTEM_PROMPT,
            user_prompt=prompt_text,
            provider=provider_arg,
            model=request.llm_model,
            api_key=request.api_key,
            enable_thinking=request.enable_thinking,
            context_window=request.context_window,
            task="knowledge_base_parsing",
            response_schema=build_strict_llm_schema(CandidateFlatLLMOutput),
            ai_model_id=request.ai_model_id,
        )

        if not isinstance(parsed_data, dict):
            parsed_data = {}

        llm_name_raw = parsed_data.get("full_name")
        llm_name = str(llm_name_raw).strip() if llm_name_raw else None
        llm_contact = parsed_data.get("contact_info") or {}
        if not isinstance(llm_contact, dict):
            llm_contact = {}

        raw_sections = _extract_raw_sections(parsed_data)

        if fast_clause is not None:
            raw_sections = [s for s in raw_sections if s.get("id") != "clause"]
            raw_sections.append(fast_clause)

        if not exclude_projects:
            proj_source = segments.get("projects") or cleaned_text
            for sec in raw_sections:
                if sec.get("id") == "projects" and isinstance(sec.get("items"), list):
                    _backfill_project_urls(proj_source, sec["items"])

        return raw_sections, llm_name, llm_contact

    @classmethod
    async def _parse_large_projects_batches(
        cls,
        projects_text: str,
        request: CandidateAIFillRequest,
    ) -> list[dict[str, Any]]:
        """Parse an oversized projects section using large high-context batches."""
        provider_arg = None if request.llm_provider == "default" else request.llm_provider
        chunks = _split_projects_into_chunks(
            projects_text,
            small_section_threshold=12_000,
            max_chunk_chars=12_000,
            huge_block_threshold=6_000,
            max_blocks_per_batch=6,
        )
        schema = build_strict_llm_schema(ProjectsSectionLLMOutput)
        combined_items: list[dict[str, Any]] = []

        for idx, chunk_text in enumerate(chunks):
            res = await llm_client.generate_json(
                system_prompt=SECTION_PROMPTS["projects"],
                user_prompt=chunk_text,
                provider=provider_arg,
                model=request.llm_model,
                api_key=request.api_key,
                enable_thinking=request.enable_thinking,
                context_window=request.context_window,
                max_tokens=8192,
                task="knowledge_base_parsing",
                response_schema=schema,
                ai_model_id=request.ai_model_id,
            )
            items = (
                res
                if isinstance(res, list)
                else (res.get("items", []) if isinstance(res, dict) else [])
            )
            if isinstance(items, list):
                _backfill_project_urls(chunk_text, items)
                combined_items.extend(it for it in items if isinstance(it, dict))
            logger.debug(
                "Large projects batch %d/%d extracted %d items",
                idx + 1,
                len(chunks),
                len(items) if isinstance(items, list) else 0,
            )

        return combined_items

    @classmethod
    async def _apply_parsed_data(
        cls,
        *,
        candidate: CandidateProfile,
        raw_name: str | None,
        raw_contact: dict[str, Any],
        sanitized_sections: list[dict[str, Any]],
        mode: str,
        db: AsyncSession,
        strategy_label: str,
    ) -> CandidateProfile:
        """Persist sanitized candidate data in replace or merge mode."""
        if mode == "replace":
            existing_flagship_names: set[str] = set()
            for existing_sec in candidate.sections or []:
                if isinstance(existing_sec, dict) and existing_sec.get("type") == "projects":
                    for existing_proj in existing_sec.get("items") or []:
                        if isinstance(existing_proj, dict) and existing_proj.get("is_flagship"):
                            proj_name = str(existing_proj.get("name") or "").strip().lower()
                            if proj_name:
                                existing_flagship_names.add(proj_name)

            if existing_flagship_names:
                for new_sec in sanitized_sections:
                    if isinstance(new_sec, dict) and new_sec.get("type") == "projects":
                        for new_proj in new_sec.get("items") or []:
                            if isinstance(new_proj, dict):
                                proj_name = str(new_proj.get("name") or "").strip().lower()
                                if proj_name in existing_flagship_names:
                                    new_proj["is_flagship"] = True

            if raw_name and str(raw_name).strip():
                candidate.full_name = str(raw_name).strip()

            contact_obj = CandidateContactInfo(
                email=raw_contact.get("email") or None,
                phone=raw_contact.get("phone") or None,
                location=raw_contact.get("location") or None,
                github=raw_contact.get("github") or None,
                linkedin=raw_contact.get("linkedin") or None,
                portfolio=raw_contact.get("portfolio") or None,
            )
            candidate.contact_info = contact_obj.model_dump(mode="json")
            candidate.sections = sanitized_sections
            candidate.default_sections = _normalize_default_sections(candidate.default_sections)
            flag_modified(candidate, "default_sections")
        else:
            if raw_name and str(raw_name).strip():
                candidate.full_name = str(raw_name).strip()

            current_contact = dict(candidate.contact_info or {})
            for key in ["email", "phone", "location", "github", "linkedin", "portfolio"]:
                val = raw_contact.get(key)
                if val and str(val).strip():
                    current_contact[key] = str(val).strip()
            candidate.contact_info = current_contact

            current_sections = list(candidate.sections or [])
            existing_sec_ids = {
                s.get("id") for s in current_sections if isinstance(s, dict) and "id" in s
            }
            for sec_id in STANDARD_SECTION_ORDER:
                if sec_id not in existing_sec_ids:
                    current_sections.append(copy.deepcopy(DEFAULT_SECTION_SKELETONS[sec_id]))

            sections_by_id: dict[str, dict[str, Any]] = {
                s["id"]: s for s in current_sections if isinstance(s, dict) and "id" in s
            }

            for new_sec in sanitized_sections:
                sec_id = new_sec.get("id")
                if not sec_id or sec_id not in sections_by_id:
                    continue

                curr_sec = sections_by_id[sec_id]

                if sec_id == "summary":
                    new_content = str(new_sec.get("content") or "").strip()
                    if new_content:
                        curr_sec["content"] = new_content

                elif sec_id == "skills":
                    new_items = new_sec.get("items", [])
                    if new_items:
                        curr_items = curr_sec.setdefault("items", [])
                        cat_map = {
                            it.get("category", "").strip().lower(): it
                            for it in curr_items
                            if isinstance(it, dict)
                        }

                        for new_cat in new_items:
                            cat_name = str(new_cat.get("category") or "").strip()
                            cat_key = cat_name.lower()
                            new_skills = [
                                str(s).strip() for s in new_cat.get("skills", []) if str(s).strip()
                            ]
                            if not new_skills:
                                continue

                            if cat_key in cat_map:
                                target_cat = cat_map[cat_key]
                                target_cat["skills"] = _merge_str_list(
                                    target_cat.get("skills", []), new_skills
                                )
                            else:
                                curr_items.append({"category": cat_name, "skills": new_skills})
                                cat_map[cat_key] = curr_items[-1]

                elif sec_id in _MERGE_SECTION_SPECS:
                    key_fields, scalar_fields, list_fields = _MERGE_SECTION_SPECS[sec_id]
                    _merge_keyed_items(
                        curr_sec,
                        new_sec.get("items", []),
                        key_fields=key_fields,
                        scalar_fields=scalar_fields,
                        list_fields=list_fields,
                    )

                elif sec_id == "interests":
                    new_items = new_sec.get("items", [])
                    if new_items:
                        curr_sec["items"] = _merge_str_list(curr_sec.get("items", []), new_items)

                elif sec_id == "clause":
                    new_content = str(new_sec.get("content") or "").strip()
                    if new_content:
                        curr_sec["content"] = new_content

            order_index = {sec_id: idx for idx, sec_id in enumerate(STANDARD_SECTION_ORDER)}
            current_sections.sort(key=lambda s: order_index.get(s.get("id", ""), 999))
            candidate.sections = current_sections

        flag_modified(candidate, "contact_info")
        flag_modified(candidate, "sections")
        await db.commit()
        await db.refresh(candidate)
        logger.info(
            "Candidate profile updated via AI fill (strategy=%s, mode=%s) for %s",
            strategy_label,
            mode,
            candidate.full_name,
        )
        return candidate

    @classmethod
    async def parse_and_apply(
        cls, request: CandidateAIFillRequest, db: AsyncSession
    ) -> CandidateProfile:
        """Parse raw text via adaptive LLM strategy and apply in replace or merge mode."""
        candidate = await cls.get_or_create_candidate(db)

        cleaned_text = _preprocess_raw_text(request.text)

        # 1. Deterministic regex extraction of contact info & name
        regex_contact = _extract_contact_info_regex(cleaned_text)

        # 2. Text pre-segmentation & model capability detection
        segments = _segment_raw_text(cleaned_text)
        recognized_standard_sections = [
            sec_id for sec_id in segments if sec_id in STANDARD_SECTION_ORDER
        ]

        raw_name: str | None = regex_contact.get("full_name")
        raw_contact: dict[str, Any] = {
            k: v for k, v in regex_contact.items() if k != "full_name" and v is not None
        }

        provider_arg = None if request.llm_provider == "default" else request.llm_provider
        model_profile = await llm_client.get_effective_model_profile(
            task="knowledge_base_parsing",
            provider=provider_arg,
            model=request.llm_model,
            ai_model_id=request.ai_model_id,
            context_window=request.context_window,
        )
        is_cloud = model_profile.get("kind") == "cloud"
        eff_ctx = int(model_profile.get("context_window") or 32768)
        has_large_context = is_cloud or eff_ctx >= _MIN_SINGLE_PASS_CONTEXT_WINDOW

        was_segmented = len(recognized_standard_sections) >= 2
        projects_len = len(segments.get("projects", ""))

        if not was_segmented or (
            has_large_context
            and len(cleaned_text) <= _SINGLE_PASS_MAX_CHARS
            and projects_len <= _SINGLE_PASS_MAX_PROJECTS_CHARS
        ):
            strategy_label = "single_pass"
            raw_sections, llm_name, llm_contact = await cls._parse_single_pass(
                cleaned_text=cleaned_text,
                segments=segments,
                request=request,
                exclude_projects=False,
            )
            if llm_name and not raw_name:
                raw_name = llm_name
            for k in ["email", "phone", "location", "github", "linkedin", "portfolio"]:
                if not raw_contact.get(k) and llm_contact.get(k):
                    raw_contact[k] = llm_contact[k]
        elif has_large_context and "projects" in segments and projects_len > 0:
            strategy_label = "hybrid_large_doc"
            raw_sections, llm_name, llm_contact = await cls._parse_single_pass(
                cleaned_text=cleaned_text,
                segments=segments,
                request=request,
                exclude_projects=True,
            )
            if llm_name and not raw_name:
                raw_name = llm_name
            for k in ["email", "phone", "location", "github", "linkedin", "portfolio"]:
                if not raw_contact.get(k) and llm_contact.get(k):
                    raw_contact[k] = llm_contact[k]
            project_items = await cls._parse_large_projects_batches(
                projects_text=segments["projects"],
                request=request,
            )
            raw_sections = [s for s in raw_sections if s.get("id") != "projects"]
            raw_sections.append(
                {
                    "id": "projects",
                    "type": "projects",
                    "title": "Projekty",
                    "items": project_items,
                }
            )
        else:
            strategy_label = "segmented_batched"
            raw_sections, seg_name = await cls._parse_segmented_sections(
                segments=segments,
                request=request,
            )
            if seg_name and not raw_name:
                raw_name = seg_name

        sanitized_sections = _sanitize_parsed_sections(raw_sections)

        # 3. Post-processing Guardrails (Relocate misplaced projects & backfill contacts)
        sanitized_sections, raw_contact = _enforce_cross_section_guardrails(
            sections=sanitized_sections,
            contact_info=raw_contact,
            raw_text=cleaned_text,
            relocate_projects=not (was_segmented and "projects" in segments),
        )

        return await cls._apply_parsed_data(
            candidate=candidate,
            raw_name=raw_name,
            raw_contact=raw_contact,
            sanitized_sections=sanitized_sections,
            mode=request.mode,
            db=db,
            strategy_label=strategy_label,
        )

    @classmethod
    async def parse_pdf_and_apply(
        cls,
        *,
        pdf_bytes: bytes,
        mode: str,
        llm_provider: str,
        llm_model: str | None,
        api_key: str | None,
        enable_thinking: bool | None,
        context_window: int | None,
        ai_model_id: uuid.UUID | None,
        db: AsyncSession,
    ) -> CandidateProfile:
        """Parse an uploaded PDF document directly via multimodal LLM single-pass."""
        candidate = await cls.get_or_create_candidate(db)
        provider_arg = None if llm_provider == "default" else llm_provider
        pdf_b64 = base64.b64encode(pdf_bytes).decode("ascii")

        parsed_data = await llm_client.generate_json(
            system_prompt=CANDIDATE_PDF_SYSTEM_PROMPT,
            user_prompt=(
                "Wyodrębnij pełną bazę wiedzy kandydata z załączonego dokumentu PDF "
                "zgodnie ze schematem JSON."
            ),
            provider=provider_arg,
            model=llm_model,
            api_key=api_key,
            enable_thinking=enable_thinking,
            context_window=context_window,
            task="knowledge_base_parsing",
            response_schema=build_strict_llm_schema(CandidateFlatLLMOutput),
            ai_model_id=ai_model_id,
            attachments=[{"mime_type": "application/pdf", "data_base64": pdf_b64}],
        )

        if not isinstance(parsed_data, dict):
            parsed_data = {}

        raw_name_val = parsed_data.get("full_name")
        raw_name = str(raw_name_val).strip() if raw_name_val else None
        llm_contact = parsed_data.get("contact_info") or {}
        raw_contact: dict[str, Any] = {}
        if isinstance(llm_contact, dict):
            for k in ["email", "phone", "location", "github", "linkedin", "portfolio"]:
                val = llm_contact.get(k)
                if val and str(val).strip():
                    raw_contact[k] = str(val).strip()

        raw_sections = _extract_raw_sections(parsed_data)
        sanitized_sections = _sanitize_parsed_sections(raw_sections)
        sanitized_sections, raw_contact = _enforce_cross_section_guardrails(
            sections=sanitized_sections,
            contact_info=raw_contact,
            raw_text="",
            relocate_projects=True,
        )

        return await cls._apply_parsed_data(
            candidate=candidate,
            raw_name=raw_name,
            raw_contact=raw_contact,
            sanitized_sections=sanitized_sections,
            mode=mode,
            db=db,
            strategy_label="multimodal_pdf",
        )


candidate_parser = CandidateParser()
