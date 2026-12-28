"""Pydantic schemas for Candidate Knowledge Base and Profile."""

from datetime import datetime
from typing import Any, Literal, cast
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class CandidateContactInfo(BaseModel):
    """Candidate contact details and external links."""

    email: str | None = Field(default=None, description="Contact email address")
    phone: str | None = Field(default=None, description="Contact telephone number")
    location: str | None = Field(default=None, description="City / Country of residence")
    github: str | None = Field(default=None, description="GitHub profile URL")
    linkedin: str | None = Field(default=None, description="LinkedIn profile URL")
    portfolio: str | None = Field(default=None, description="Personal website or portfolio URL")

    model_config = ConfigDict(extra="ignore")


class SkillCategoryItem(BaseModel):
    """Group of skills under a category."""

    category: str = Field(..., description="Category title (e.g. Languages, Frameworks, Cloud)")
    skills: list[str] = Field(default_factory=list, description="List of specific technologies")

    model_config = ConfigDict(extra="ignore")


class ExperienceItem(BaseModel):
    """Single work experience entry."""

    position: str = Field(..., description="Job role or title")
    company: str = Field(..., description="Employer company name")
    location: str = Field(default="", description="Location or Remote")
    start_date: str = Field(
        default="",
        description="Start date: YYYY-MM-DD, YYYY-MM, YYYY, or 'present'",
    )
    end_date: str = Field(
        default="present",
        description="End date: YYYY-MM-DD, YYYY-MM, YYYY, or 'present'",
    )
    highlights: list[str] = Field(
        default_factory=list, description="Key accomplishments and responsibilities"
    )

    model_config = ConfigDict(extra="ignore")


class ProjectItem(BaseModel):
    """Single project portfolio entry."""

    name: str = Field(..., description="Project name")
    role: str = Field(default="", description="Candidate's role in the project")
    url: str = Field(default="", description="Repository or live demonstration URL")
    start_date: str = Field(
        default="",
        description="Start date: YYYY-MM-DD, YYYY-MM, YYYY, or 'present'",
    )
    end_date: str = Field(
        default="",
        description="End date: YYYY-MM-DD, YYYY-MM, YYYY, or 'present'",
    )
    description: str = Field(
        default="",
        description="Comprehensive technical summary of purpose, architecture, and key features",
    )
    technologies: list[str] = Field(
        default_factory=list, description="Stack of technologies utilized"
    )
    is_flagship: bool = Field(
        default=False,
        description=(
            "Whether the candidate marked this project as a flagship portfolio highlight "
            "prioritized for the flagship slot during CV generation"
        ),
    )

    model_config = ConfigDict(extra="ignore")

    @field_validator("is_flagship", mode="before")
    @classmethod
    def normalize_is_flagship(cls, value: object) -> bool:
        if value is None:
            return False
        if isinstance(value, bool):
            return value
        if isinstance(value, str):
            return value.strip().lower() in {"true", "1", "yes"}
        return bool(value)


class EducationItem(BaseModel):
    """Single education entry."""

    institution: str = Field(..., description="University, college, or academy name")
    degree: str = Field(..., description="Degree obtained (e.g. Inżynier, Magister, BSc)")
    field_of_study: str = Field(default="", description="Major or area of specialization")
    start_date: str = Field(
        default="",
        description="Start date: YYYY-MM-DD, YYYY-MM, YYYY, or 'present'",
    )
    end_date: str = Field(
        default="",
        description="Graduation or end date: YYYY-MM-DD, YYYY-MM, YYYY, or 'present'",
    )

    model_config = ConfigDict(extra="ignore")


class CertificateItem(BaseModel):
    """Professional certification entry."""

    name: str = Field(..., description="Certification or course name")
    issuer: str = Field(default="", description="Issuing organization (e.g. AWS, CNCF)")
    issue_date: str = Field(
        default="",
        description="Issue date: YYYY-MM-DD, YYYY-MM, YYYY, or 'present'",
    )

    model_config = ConfigDict(extra="ignore")


class LanguageItem(BaseModel):
    """Foreign or native language proficiency entry."""

    name: str = Field(..., description="Language name (e.g. Polski, Angielski, Niemiecki)")
    level: str = Field(
        ...,
        description=(
            "Proficiency level (e.g. C1, B2, Średniozaawansowany, Biegły, Ojczysty / Native)"
        ),
    )

    model_config = ConfigDict(extra="ignore")


class TrainingItem(BaseModel):
    """Professional training or course completion entry."""

    name: str = Field(..., description="Training or course title")
    organizer: str = Field(default="", description="Training provider, academy, or platform")
    date: str = Field(
        default="",
        description="Completion date: YYYY-MM-DD, YYYY-MM, YYYY, or 'present'",
    )
    description: str = Field(default="", description="Brief description or covered skills")

    model_config = ConfigDict(extra="ignore")


class AchievementItem(BaseModel):
    """Award, honor, competition, or milestone entry."""

    title: str = Field(..., description="Achievement or award title")
    issuer: str = Field(default="", description="Granting institution, competition, or context")
    date: str = Field(
        default="",
        description="Achievement date: YYYY-MM-DD, YYYY-MM, YYYY, or 'present'",
    )
    description: str = Field(default="", description="Description and impact of the achievement")

    model_config = ConfigDict(extra="ignore")


class SummarySectionBlock(BaseModel):
    """Professional summary section."""

    id: str = Field(default="summary", description="Section identifier")
    type: Literal["summary"] = Field(default="summary", description="Section discriminator")
    title: str = Field(default="O mnie", description="Header title")
    content: str = Field(default="", description="Tailored text content of summary")

    model_config = ConfigDict(extra="ignore")


class SkillsSectionBlock(BaseModel):
    """Technical skills section."""

    id: str = Field(default="skills", description="Section identifier")
    type: Literal["skills"] = Field(default="skills", description="Section discriminator")
    title: str = Field(default="Umiejętności", description="Header title")
    items: list[SkillCategoryItem] = Field(
        default_factory=list, description="List of skill categories"
    )

    model_config = ConfigDict(extra="ignore")


class ExperienceSectionBlock(BaseModel):
    """Work experience section."""

    id: str = Field(default="experience", description="Section identifier")
    type: Literal["experience"] = Field(default="experience", description="Section discriminator")
    title: str = Field(default="Doświadczenie zawodowe", description="Header title")
    items: list[ExperienceItem] = Field(
        default_factory=list, description="Chronological work positions"
    )

    model_config = ConfigDict(extra="ignore")


class ProjectsSectionBlock(BaseModel):
    """Featured projects section."""

    id: str = Field(default="projects", description="Section identifier")
    type: Literal["projects"] = Field(default="projects", description="Section discriminator")
    title: str = Field(default="Projekty", description="Header title")
    items: list[ProjectItem] = Field(default_factory=list, description="Portfolio project items")

    model_config = ConfigDict(extra="ignore")


class EducationSectionBlock(BaseModel):
    """Formal education section."""

    id: str = Field(default="education", description="Section identifier")
    type: Literal["education"] = Field(default="education", description="Section discriminator")
    title: str = Field(default="Edukacja", description="Header title")
    items: list[EducationItem] = Field(default_factory=list, description="Education records")

    model_config = ConfigDict(extra="ignore")


class CertificatesSectionBlock(BaseModel):
    """Professional certificates section."""

    id: str = Field(default="certificates", description="Section identifier")
    type: Literal["certificates"] = Field(
        default="certificates", description="Section discriminator"
    )
    title: str = Field(default="Certyfikaty", description="Header title")
    items: list[CertificateItem] = Field(
        default_factory=list, description="Certificates and credentials"
    )

    model_config = ConfigDict(extra="ignore")


class LanguagesSectionBlock(BaseModel):
    """Foreign or native languages section."""

    id: str = Field(default="languages", description="Section identifier")
    type: Literal["languages"] = Field(default="languages", description="Section discriminator")
    title: str = Field(default="Znajomość języków", description="Header title")
    items: list[LanguageItem] = Field(
        default_factory=list, description="Languages and proficiency levels"
    )

    model_config = ConfigDict(extra="ignore")


class TrainingsSectionBlock(BaseModel):
    """Professional courses and trainings section."""

    id: str = Field(default="trainings", description="Section identifier")
    type: Literal["trainings"] = Field(default="trainings", description="Section discriminator")
    title: str = Field(default="Szkolenia", description="Header title")
    items: list[TrainingItem] = Field(
        default_factory=list, description="Courses and professional trainings"
    )

    model_config = ConfigDict(extra="ignore")


class AchievementsSectionBlock(BaseModel):
    """Honors, awards, and milestones section."""

    id: str = Field(default="achievements", description="Section identifier")
    type: Literal["achievements"] = Field(
        default="achievements", description="Section discriminator"
    )
    title: str = Field(default="Osiągnięcia", description="Header title")
    items: list[AchievementItem] = Field(
        default_factory=list, description="Key accomplishments and honors"
    )

    model_config = ConfigDict(extra="ignore")


class InterestsSectionBlock(BaseModel):
    """Personal interests and hobbies section (concise tags only)."""

    id: str = Field(default="interests", description="Section identifier")
    type: Literal["interests"] = Field(default="interests", description="Section discriminator")
    title: str = Field(default="Zainteresowania", description="Header title")
    items: list[str] = Field(default_factory=list, description="List of concise interest tags")

    model_config = ConfigDict(extra="ignore")


class ClauseSectionBlock(BaseModel):
    """GDPR / RODO legal compliance clause section."""

    id: str = Field(default="clause", description="Section identifier")
    type: Literal["clause"] = Field(default="clause", description="Section discriminator")
    title: str = Field(default="Klauzula RODO", description="Header title")
    content: str = Field(default="", description="Legal processing consent text")

    model_config = ConfigDict(extra="ignore")


class CustomSectionBlock(BaseModel):
    """Custom or generic section block."""

    id: str = Field(..., description="Unique section identifier")
    type: str = Field(default="custom", description="Custom section type identifier")
    title: str = Field(default="", description="Section header title")
    content: str | None = Field(default=None, description="Optional narrative text")
    items: list[str] = Field(default_factory=list, description="Optional bullet items")

    model_config = ConfigDict(extra="ignore")


class PageBreakSectionBlock(BaseModel):
    """Page break separator block between resume sections."""

    id: str = Field(default="pagebreak", description="Section identifier")
    type: Literal["pagebreak"] = Field(default="pagebreak", description="Section discriminator")
    title: str = Field(default="Separator stron", description="Header title")

    model_config = ConfigDict(extra="ignore")


CandidateSectionBlock = (
    SummarySectionBlock
    | SkillsSectionBlock
    | ExperienceSectionBlock
    | ProjectsSectionBlock
    | EducationSectionBlock
    | CertificatesSectionBlock
    | LanguagesSectionBlock
    | TrainingsSectionBlock
    | AchievementsSectionBlock
    | InterestsSectionBlock
    | ClauseSectionBlock
    | PageBreakSectionBlock
    | CustomSectionBlock
)


SectionGenerationMode = Literal["off", "raw", "ai"]

DEFAULT_SECTION_CONFIGS: list[dict[str, str]] = [
    {"id": "summary", "mode": "ai"},
    {"id": "skills", "mode": "ai"},
    {"id": "experience", "mode": "ai"},
    {"id": "projects", "mode": "ai"},
    {"id": "education", "mode": "raw"},
    {"id": "certificates", "mode": "raw"},
    {"id": "languages", "mode": "raw"},
    {"id": "trainings", "mode": "raw"},
    {"id": "achievements", "mode": "ai"},
    {"id": "interests", "mode": "raw"},
    {"id": "clause", "mode": "ai"},
]


class SectionDefaultConfig(BaseModel):
    """Configuration specifying default inclusion and generation mode for a CV section."""

    id: str = Field(..., description="Section identifier (e.g. 'summary', 'skills')")
    mode: SectionGenerationMode = Field(
        default="ai",
        description=(
            "Default mode: 'off' (do not include), 'raw' (from knowledge base), "
            "'ai' (generate with AI)"
        ),
    )

    model_config = ConfigDict(extra="ignore")


class SummarySectionLLMOutput(BaseModel):
    """Structured LLM output for summary section extraction."""

    content: str = Field(default="", description="Professional summary narrative")

    model_config = ConfigDict(extra="ignore")


class SkillsSectionLLMOutput(BaseModel):
    """Structured LLM output for skills section extraction."""

    items: list[SkillCategoryItem] = Field(
        default_factory=list, description="Categorized candidate skills"
    )

    model_config = ConfigDict(extra="ignore")


class ExperienceSectionLLMOutput(BaseModel):
    """Structured LLM output for experience section extraction."""

    items: list[ExperienceItem] = Field(
        default_factory=list, description="Work experience and internship entries"
    )

    model_config = ConfigDict(extra="ignore")


class ProjectsSectionLLMOutput(BaseModel):
    """Structured LLM output for projects section extraction."""

    items: list[ProjectItem] = Field(
        default_factory=list, description="Technical and portfolio project entries"
    )

    model_config = ConfigDict(extra="ignore")


class EducationSectionLLMOutput(BaseModel):
    """Structured LLM output for education section extraction."""

    items: list[EducationItem] = Field(
        default_factory=list, description="Education and degree entries"
    )

    model_config = ConfigDict(extra="ignore")


class CertificatesSectionLLMOutput(BaseModel):
    """Structured LLM output for certificates section extraction."""

    items: list[CertificateItem] = Field(
        default_factory=list, description="Professional certification entries"
    )

    model_config = ConfigDict(extra="ignore")


class LanguagesSectionLLMOutput(BaseModel):
    """Structured LLM output for languages section extraction."""

    items: list[LanguageItem] = Field(
        default_factory=list, description="Language proficiency entries"
    )

    model_config = ConfigDict(extra="ignore")


class TrainingsSectionLLMOutput(BaseModel):
    """Structured LLM output for trainings section extraction."""

    items: list[TrainingItem] = Field(
        default_factory=list, description="Completed trainings and courses"
    )

    model_config = ConfigDict(extra="ignore")


class AchievementsSectionLLMOutput(BaseModel):
    """Structured LLM output for achievements section extraction."""

    items: list[AchievementItem] = Field(
        default_factory=list, description="Awards, hackathons, and honors"
    )

    model_config = ConfigDict(extra="ignore")


class InterestsSectionLLMOutput(BaseModel):
    """Structured LLM output for interests section extraction."""

    items: list[str] = Field(
        default_factory=list,
        max_length=30,
        description="Concise interest tags explicitly mentioned in input (max 30)",
    )

    model_config = ConfigDict(extra="ignore")


class CandidateContactLLMOutput(BaseModel):
    """Flat union-free contact details schema for structured LLM extraction."""

    email: str = Field(default="", description="Contact email address or empty string")
    phone: str = Field(default="", description="Contact telephone number or empty string")
    location: str = Field(default="", description="City / Country of residence or empty string")
    github: str = Field(default="", description="GitHub profile URL or handle or empty string")
    linkedin: str = Field(default="", description="LinkedIn profile URL or handle or empty string")
    portfolio: str = Field(
        default="", description="Personal website or portfolio URL or empty string"
    )

    model_config = ConfigDict(extra="ignore")


class CandidateFlatLLMOutput(BaseModel):
    """Flat, union-free structured LLM output for single-pass candidate extraction."""

    full_name: str = Field(default="", description="Candidate full name or empty string")
    contact_info: CandidateContactLLMOutput = Field(
        default_factory=CandidateContactLLMOutput,
        description="Extracted contact details",
    )
    summary: str = Field(
        default="", description="Professional summary or bio narrative (or empty string)"
    )
    skills: list[SkillCategoryItem] = Field(
        default_factory=list, description="Categorized candidate skills"
    )
    experience: list[ExperienceItem] = Field(
        default_factory=list, description="Work experience and internship entries"
    )
    projects: list[ProjectItem] = Field(
        default_factory=list, description="Technical and portfolio project entries"
    )
    education: list[EducationItem] = Field(
        default_factory=list, description="Formal education and degree entries"
    )
    certificates: list[CertificateItem] = Field(
        default_factory=list, description="Professional certification and exam entries"
    )
    languages: list[LanguageItem] = Field(
        default_factory=list, description="Spoken and written language proficiencies"
    )
    trainings: list[TrainingItem] = Field(
        default_factory=list, description="Completed trainings, courses, and workshops"
    )
    achievements: list[AchievementItem] = Field(
        default_factory=list, description="Awards, hackathons, scholarships, and honors"
    )
    interests: InterestsSectionLLMOutput = Field(
        default_factory=InterestsSectionLLMOutput,
        description="Concise personal interest tags",
    )
    clause: str = Field(default="", description="RODO / GDPR consent clause text (or empty string)")

    model_config = ConfigDict(extra="ignore")


class CandidateLightSectionsLLMOutput(BaseModel):
    """Batched union-free LLM output for lightweight candidate sections."""

    education: list[EducationItem] = Field(
        default_factory=list, description="Formal education and degree entries"
    )
    certificates: list[CertificateItem] = Field(
        default_factory=list, description="Professional certification and exam entries"
    )
    languages: list[LanguageItem] = Field(
        default_factory=list, description="Spoken and written language proficiencies"
    )
    trainings: list[TrainingItem] = Field(
        default_factory=list, description="Completed trainings, courses, and workshops"
    )
    achievements: list[AchievementItem] = Field(
        default_factory=list, description="Awards, hackathons, scholarships, and honors"
    )
    interests: InterestsSectionLLMOutput = Field(
        default_factory=InterestsSectionLLMOutput,
        description="Concise personal interest tags",
    )

    model_config = ConfigDict(extra="ignore")


class CandidateFullLLMOutput(BaseModel):
    """Structured LLM output for full-document candidate knowledge base extraction."""

    full_name: str | None = Field(default=None, description="Candidate full name or null")
    contact_info: CandidateContactInfo = Field(
        default_factory=CandidateContactInfo,
        description="Extracted contact details",
    )
    sections: list[CandidateSectionBlock] = Field(
        default_factory=list,
        description="Extracted standard candidate knowledge base sections",
    )

    model_config = ConfigDict(extra="ignore")


def build_strict_llm_schema(model: type[BaseModel]) -> dict[str, Any]:
    """Build an inlined strict JSON schema without $defs/$ref/title/default for LLM outputs."""
    raw_schema = model.model_json_schema()
    defs = raw_schema.get("$defs")
    defs_map: dict[str, Any] = defs if isinstance(defs, dict) else {}

    def _resolve(node: Any, seen_refs: frozenset[str]) -> Any:
        if isinstance(node, list):
            return [_resolve(item, seen_refs) for item in node]
        if not isinstance(node, dict):
            return node

        working = dict(node)
        ref = working.pop("$ref", None)
        if isinstance(ref, str) and ref.startswith("#/$defs/"):
            def_name = ref[len("#/$defs/") :]
            if def_name in defs_map and def_name not in seen_refs:
                target = _resolve(defs_map[def_name], seen_refs | {def_name})
                if isinstance(target, dict):
                    merged = dict(target)
                    for k, v in working.items():
                        if k not in ("$defs", "title", "default"):
                            merged[k] = _resolve(v, seen_refs)
                    if merged.get("type") == "object" and isinstance(
                        merged.get("properties"), dict
                    ):
                        merged["required"] = list(merged["properties"].keys())
                    return merged

        cleaned: dict[str, Any] = {}
        for k, v in working.items():
            if k in ("$defs", "title", "default"):
                continue
            if k == "const":
                if "enum" not in working:
                    cleaned["enum"] = [v]
                continue
            if k == "properties" and isinstance(v, dict):
                cleaned["properties"] = {
                    prop_name: _resolve(prop_schema, seen_refs)
                    for prop_name, prop_schema in v.items()
                }
            elif k in ("anyOf", "oneOf", "allOf") and isinstance(v, list):
                cleaned[k] = [_resolve(sub, seen_refs) for sub in v]
            elif k == "items":
                cleaned["items"] = _resolve(v, seen_refs)
            else:
                cleaned[k] = _resolve(v, seen_refs)

        if cleaned.get("type") == "object" and isinstance(cleaned.get("properties"), dict):
            cleaned["required"] = list(cleaned["properties"].keys())

        return cleaned

    resolved = _resolve(raw_schema, frozenset())
    return resolved if isinstance(resolved, dict) else {}


def _normalize_default_section_items(v: object) -> list[object]:
    if not isinstance(v, list):
        return []
    parsed: list[object] = []
    for item in v:
        if isinstance(item, str):
            parsed.append({"id": item, "mode": "ai"})
        elif isinstance(item, dict):
            parsed.append(item)
        elif hasattr(item, "model_dump"):
            parsed.append(item.model_dump())
    return parsed


class CandidateProfileBase(BaseModel):
    """Base schema for candidate profile."""

    full_name: str = Field(..., description="Candidate full name")
    contact_info: CandidateContactInfo = Field(
        default_factory=CandidateContactInfo,
        description="Contact details and professional links",
    )
    sections: list[CandidateSectionBlock] = Field(
        default_factory=list,
        description=(
            "Polymorphic list of knowledge base blocks (experience, projects, education, certs)"
        ),
    )
    default_sections: list[SectionDefaultConfig] = Field(
        default_factory=lambda: [
            SectionDefaultConfig(id=cfg["id"], mode=cast(SectionGenerationMode, cfg["mode"]))
            for cfg in DEFAULT_SECTION_CONFIGS
        ],
        description="List of section configurations specifying default generation mode",
    )

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Imię i nazwisko nie może być puste")
        return cleaned

    @field_validator("default_sections", mode="before")
    @classmethod
    def parse_default_sections(cls, v: object) -> list[object]:
        return _normalize_default_section_items(v)


class CandidateProfileCreate(CandidateProfileBase):
    """Schema for initializing candidate profile."""

    pass


class CandidateProfileUpdate(BaseModel):
    """Schema for updating candidate profile knowledge base."""

    full_name: str | None = None
    contact_info: CandidateContactInfo | None = None
    sections: list[CandidateSectionBlock] | None = None
    default_sections: list[SectionDefaultConfig] | None = None

    @field_validator("full_name")
    @classmethod
    def validate_full_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Imię i nazwisko nie może być puste")
        return cleaned

    @field_validator("default_sections", mode="before")
    @classmethod
    def parse_default_sections(cls, v: object) -> list[object] | None:
        if v is None:
            return None
        return _normalize_default_section_items(v)


class CandidateProfileRead(CandidateProfileBase):
    """Schema for reading candidate profile."""

    id: UUID = Field(..., description="Profile identifier")
    updated_at: datetime = Field(..., description="Timestamp of last knowledge base edit")

    model_config = ConfigDict(from_attributes=True)


class CandidateAIFillRequest(BaseModel):
    """Request payload for auto-filling candidate knowledge base via AI."""

    text: str = Field(
        ...,
        min_length=5,
        max_length=200_000,
        description="Full text to extract candidate data from",
    )
    llm_provider: Literal["default", "local", "api", "ollama", "gemini", "openai", "openrouter"] = (
        Field(
            default="default",
            description=(
                "Wybrany dostawca LLM: default, local, api, ollama, gemini, openai, openrouter"
            ),
        )
    )
    llm_model: str | None = Field(default=None, description="Opcjonalny model LLM")
    api_key: str | None = Field(default=None, description="Opcjonalny klucz API")
    enable_thinking: bool | None = Field(
        default=None,
        description="Włącz tryb namysłu (reasoning / thinking)",
    )
    context_window: int | None = Field(
        default=None,
        ge=2048,
        le=2_000_000,
        description="Rozmiar okna kontekstowego (num_ctx dla Ollama / limit kontekstu)",
    )
    mode: Literal["merge", "replace"] = Field(
        default="merge",
        description="Tryb: 'merge' (scalenie) lub 'replace' (zastąpienie)",
    )
    ai_model_id: UUID | None = Field(
        default=None,
        description="Opcjonalne ID modelu z bazy modeli AI wybranego jednorazowo do parsowania",
    )
