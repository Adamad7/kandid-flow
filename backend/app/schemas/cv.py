"""Pydantic schemas for CV generation, versioning, live preview, and inline refinement."""

import re
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.candidate import CandidateContactInfo, CandidateSectionBlock

TailoringModeType = Literal["targeted_summary_keywords", "full"]

HEX_COLOR_REGEX = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")


class CVElementStyle(BaseModel):
    """Typography and styling configuration for an individual CV element."""

    font_family: str | None = Field(default=None, description="Element font family")
    font_size_pt: float | None = Field(default=None, description="Font size in pt")
    font_weight: str | None = Field(
        default=None, description="Font weight: regular, medium, semibold, bold"
    )

    model_config = ConfigDict(extra="ignore")


class CVStyling(BaseModel):
    """Global styling and typography configuration for CV compilation."""

    accent_color: str = Field(
        default="#2563eb",
        description="Hex accent color applied to section headings, dividers, and job title",
    )
    document_font_family: str = Field(
        default="Liberation Sans", description="Global document font family"
    )
    full_name: CVElementStyle = Field(
        default_factory=lambda: CVElementStyle(
            font_family="Liberation Sans", font_size_pt=18.0, font_weight="bold"
        ),
        description="Full name typography style",
    )
    job_title: CVElementStyle = Field(
        default_factory=lambda: CVElementStyle(
            font_family="Liberation Sans", font_size_pt=11.0, font_weight="semibold"
        ),
        description="Job title typography style",
    )
    contact_info: CVElementStyle = Field(
        default_factory=lambda: CVElementStyle(
            font_family="Liberation Sans", font_size_pt=8.5, font_weight="regular"
        ),
        description="Contact information typography style",
    )
    section_headings: CVElementStyle = Field(
        default_factory=lambda: CVElementStyle(
            font_family="Liberation Sans", font_size_pt=11.0, font_weight="bold"
        ),
        description="Section headings typography style",
    )
    section_text: CVElementStyle = Field(
        default_factory=lambda: CVElementStyle(
            font_family="Liberation Sans", font_size_pt=9.5, font_weight="regular"
        ),
        description="Section text typography style",
    )
    clause: CVElementStyle = Field(
        default_factory=lambda: CVElementStyle(
            font_family="Liberation Sans", font_size_pt=7.0, font_weight="regular"
        ),
        description="GDPR clause typography style",
    )
    heading_line_height_em: float = Field(
        default=0.65, description="Heading line height / leading in em"
    )
    section_text_line_height_em: float = Field(
        default=0.65, description="Section text line height / leading in em"
    )
    margin_x_cm: float = Field(default=1.8, description="Horizontal margin in cm")
    margin_y_cm: float = Field(default=1.8, description="Vertical margin in cm")
    section_spacing_em: float = Field(default=0.6, description="Spacing between sections in em")

    model_config = ConfigDict(extra="ignore")

    @field_validator("accent_color", mode="before")
    @classmethod
    def validate_accent_color(cls, v: Any) -> str:
        if not v or not isinstance(v, str):
            return "#2563eb"
        val = v.strip()
        if not HEX_COLOR_REGEX.fullmatch(val):
            return "#2563eb"
        return val

    @field_validator(
        "full_name",
        "job_title",
        "contact_info",
        "section_headings",
        "section_text",
        "clause",
        mode="before",
    )
    @classmethod
    def handle_none_element_styles(cls, v: Any, info: Any) -> Any:
        if v is None:
            defaults = {
                "full_name": CVElementStyle(
                    font_family="Liberation Sans", font_size_pt=18.0, font_weight="bold"
                ),
                "job_title": CVElementStyle(
                    font_family="Liberation Sans", font_size_pt=11.0, font_weight="semibold"
                ),
                "contact_info": CVElementStyle(
                    font_family="Liberation Sans", font_size_pt=8.5, font_weight="regular"
                ),
                "section_headings": CVElementStyle(
                    font_family="Liberation Sans", font_size_pt=11.0, font_weight="bold"
                ),
                "section_text": CVElementStyle(
                    font_family="Liberation Sans", font_size_pt=9.5, font_weight="regular"
                ),
                "clause": CVElementStyle(
                    font_family="Liberation Sans", font_size_pt=7.0, font_weight="regular"
                ),
            }
            return defaults.get(info.field_name, CVElementStyle())
        return v


class CVLayoutSchema(BaseModel):
    """Normalized layout schema for CV compilation and rendering."""

    full_name: str | None = Field(default=None, description="Candidate name")
    job_title: str | None = Field(
        default=None,
        description=(
            "Target job title or professional headline "
            "(e.g. 'Flutter Developer', 'Junior DevOps Engineer')"
        ),
    )
    contact_info: CandidateContactInfo | None = Field(
        default=None, description="Contact information"
    )
    language: str = Field(default="pl", description="Resume language")
    sections: list[CandidateSectionBlock] = Field(
        default_factory=list, description="Ordered list of resume sections"
    )
    styling: CVStyling = Field(
        default_factory=CVStyling, description="Styling and typography configuration"
    )

    model_config = ConfigDict(extra="ignore")

    @field_validator("styling", mode="before")
    @classmethod
    def handle_none_styling(cls, v: Any) -> Any:
        if v is None:
            return CVStyling()
        return v

    @model_validator(mode="before")
    @classmethod
    def handle_raw(cls, data: Any) -> Any:
        if isinstance(data, list):
            return {"sections": data, "styling": CVStyling()}
        if isinstance(data, dict) and data.get("styling") is None:
            data = dict(data)
            data["styling"] = CVStyling()
        return data


class CVPreviewRequest(BaseModel):
    """Payload to request an immediate vector SVG preview from Typst compiler."""

    sections: list[str] = Field(
        default_factory=list,
        description=(
            "List of section IDs to render (e.g. ['summary', 'skills', 'experience', 'projects'])"
        ),
    )
    job_offer_id: UUID | None = Field(
        default=None, description="Optional job offer ID to contextualize preview"
    )
    language: str = Field(default="pl", description="Target language of the CV: pl or en")
    custom_instructions: str | None = Field(
        default=None, description="Optional inline prompt for AI refinement"
    )
    layout_schema: CVLayoutSchema | None = Field(
        default=None, description="Structured block definitions and content to compile"
    )
    section_only: bool = Field(
        default=False,
        description=(
            "When True, render only the supplied section(s) without CV header and auto-height"
        ),
    )


class CVPreviewResponse(BaseModel):
    """Response containing compiled vector SVG for real-time preview."""

    svg_pages: list[str] = Field(
        ...,
        description="List of vector SVG markup strings, one per page of the compiled CV",
    )
    svg_content: str = Field(
        default="",
        description="Concatenated SVG markup for backward compatibility",
    )
    version_id: UUID | None = Field(
        default=None, description="Associated CV version ID if already persisted"
    )


class CVSectionConfig(BaseModel):
    """Configuration for an individual CV section in generation request."""

    id: str = Field(..., description="Section identifier (e.g. 'summary', 'skills')")
    mode: Literal["off", "raw", "ai"] = Field(
        default="ai",
        description=(
            "Section generation mode: 'off' (omit), 'raw' (verbatim from knowledge base), "
            "'ai' (tailor with AI)"
        ),
    )

    model_config = ConfigDict(extra="ignore")


class CVMatchEvidence(BaseModel):
    """Single requirement-to-evidence mapping entry in a CV match report."""

    requirement: str = Field(..., description="Job offer requirement or key skill")
    evidence: str = Field(
        default="",
        description="Concrete evidence from candidate profile or explanation of gap",
    )
    status: Literal["matched", "partial", "missing"] = Field(
        default="matched",
        description="Coverage status: matched, partial, or missing",
    )

    model_config = ConfigDict(extra="ignore")


class CVMatchReportLLMOutput(BaseModel):
    """Structured match and tailoring strategy generated by LLM before CV sections."""

    overall_score: int = Field(
        default=0,
        ge=0,
        le=100,
        description="Estimated alignment score (0-100) between candidate profile and job offer",
    )
    positioning_summary: str = Field(
        default="",
        description="1-2 sentence strategy explaining how the CV positions the candidate",
    )
    matched_keywords: list[str] = Field(
        default_factory=list,
        description="Key ATS keywords and technologies matched from candidate profile",
    )
    missing_requirements: list[str] = Field(
        default_factory=list,
        description="Requirements from the job offer missing or weak in candidate profile",
    )
    requirement_mappings: list[CVMatchEvidence] = Field(
        default_factory=list,
        description="Mapping of top job requirements to concrete candidate evidence",
    )
    recommendations: list[str] = Field(
        default_factory=list,
        description="Actionable recommendations for candidate (profile gaps, interview prep)",
    )

    model_config = ConfigDict(extra="ignore")


class CVMatchReport(CVMatchReportLLMOutput):
    """Persisted CV match report enriched with Typst layout and page budget metadata."""

    page_count: int | None = Field(
        default=None,
        ge=1,
        description="Actual compiled page count returned by Typst",
    )
    target_pages: Literal[1, 2] | None = Field(
        default=None,
        description="Requested page budget (1 or 2 pages; None means automatic)",
    )
    page_budget_compressed: bool = Field(
        default=False,
        description="Whether an automatic page-budget compression pass was executed",
    )

    model_config = ConfigDict(extra="ignore")


class CVTailoredLLMOutput(BaseModel):
    """Structured LLM output for tailored CV synthesis."""

    match_report: CVMatchReportLLMOutput | None = Field(
        default=None,
        description="Tailoring strategy and job-match analysis generated before sections",
    )
    job_title: str | None = Field(default=None, description="Tailored target job title or null")
    sections: list[CandidateSectionBlock] = Field(
        default_factory=list, description="Tailored AI-enabled sections"
    )

    model_config = ConfigDict(extra="ignore")


class CVGenerateRequest(BaseModel):
    """Request payload to initiate AI synthesis of a tailored CV version."""

    job_offer_id: UUID = Field(..., description="Target job offer to tailor against")
    sections: list[CVSectionConfig] = Field(
        default_factory=list,
        description="List of section configurations (modes: off, raw, ai)",
    )
    preset_id: UUID | None = Field(
        default=None, description="Optional Base CV Preset ID used as archetype foundation"
    )
    tailoring_mode: TailoringModeType = Field(
        default="full",
        description="Tailoring intensity: targeted_summary_keywords or full",
    )
    language: str = Field(default="pl", description="Target language for resume output: pl or en")
    target_pages: Literal[1, 2] | None = Field(
        default=None,
        description="Optional target page budget (1 or 2 pages; None = automatic)",
    )
    custom_instructions: str | None = Field(
        default=None,
        max_length=2000,
        description="Additional tailoring directives (e.g. 'Focus on Kubernetes')",
    )
    llm_provider: Literal["default", "local", "api", "ollama", "gemini", "openai"] = Field(
        default="default", description="Wybrany dostawca LLM do syntezy CV: default, local, api"
    )
    llm_model: str | None = Field(
        default=None, description="Opcjonalny identyfikator konkretnego modelu LLM"
    )
    api_key: str | None = Field(
        default=None, description="Opcjonalny niestandardowy klucz API do jednorazowego użycia"
    )
    enable_thinking: bool | None = Field(
        default=None,
        description="Włącz tryb namysłu (reasoning / thinking); None używa ustawień zadania",
    )
    ai_model_id: UUID | None = Field(
        default=None,
        description="Opcjonalne ID modelu z bazy modeli AI wybranego jednorazowo do generowania",
    )

    @field_validator("custom_instructions", mode="before")
    @classmethod
    def normalize_custom_instructions(cls, v: Any) -> str | None:
        if v is None:
            return None
        if not isinstance(v, str):
            stripped = str(v).strip()
            return stripped if stripped else None
        stripped = v.strip()
        return stripped if stripped else None

    @field_validator("sections", mode="before")
    @classmethod
    def parse_sections(cls, v: Any) -> list[dict[str, Any]]:
        if not isinstance(v, list):
            return []
        parsed: list[dict[str, Any]] = []
        for item in v:
            if isinstance(item, str):
                parsed.append({"id": item, "mode": "ai"})
            elif isinstance(item, dict):
                parsed.append(item)
            elif hasattr(item, "model_dump"):
                parsed.append(item.model_dump())
        return parsed


def _normalize_optional_title(value: Any) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        stripped = str(value).strip()
        return stripped if stripped else None
    stripped = value.strip()
    return stripped if stripped else None


class CVVersionBase(BaseModel):
    """Base schema for tailored CV version record."""

    job_offer_id: UUID = Field(..., description="Associated job offer ID")
    parent_preset_id: UUID | None = Field(
        default=None, description="Optional archetype preset ID used as baseline"
    )
    version_number: int = Field(default=1, description="Sequential version index")
    title: str | None = Field(
        default=None,
        max_length=200,
        description="Optional user-defined CV display name",
    )
    is_active: bool = Field(default=True, description="Whether this version is currently active")
    language: str = Field(default="pl", description="Resume language: pl or en")
    layout_schema: CVLayoutSchema = Field(
        ..., description="Dynamic CV layout schema and content blocks"
    )
    match_report: CVMatchReport | None = Field(
        default=None, description="Structured job-match analysis and page budget metadata"
    )
    change_summary: str | None = Field(
        default=None, description="Short summary of changes made in this version"
    )

    @field_validator("title", mode="before")
    @classmethod
    def normalize_title(cls, v: Any) -> str | None:
        return _normalize_optional_title(v)


class CVVersionCreate(CVVersionBase):
    """Schema for persisting a new CV version."""

    pass


class CVVersionUpdate(BaseModel):
    """Schema for modifying an existing CV version (e.g. from Split-View editor)."""

    parent_preset_id: UUID | None = None
    title: str | None = Field(default=None, max_length=200)
    is_active: bool | None = None
    layout_schema: CVLayoutSchema | None = None
    match_report: CVMatchReport | None = None
    change_summary: str | None = None

    @field_validator("title", mode="before")
    @classmethod
    def normalize_title(cls, v: Any) -> str | None:
        return _normalize_optional_title(v)


class CVVersionRead(CVVersionBase):
    """Schema for retrieving a saved CV version."""

    id: UUID = Field(..., description="Unique CV version identifier")
    created_at: datetime = Field(..., description="Creation timestamp")

    model_config = ConfigDict(from_attributes=True)


class CVVersionWithJobRead(CVVersionRead):
    """CV version enriched with associated job offer metadata for global CV hub."""

    job_role_title: str | None = Field(
        default=None, description="Role title from the associated job offer"
    )
    job_company_name: str | None = Field(
        default=None, description="Company name from the associated job offer"
    )
    job_status: str | None = Field(
        default=None, description="Current recruitment status of the associated job offer"
    )


class CVVersionDuplicateRequest(BaseModel):
    """Optional payload for creating a new CV version cloned from an existing one."""

    title: str | None = Field(
        default=None,
        max_length=200,
        description="Optional custom name for the new CV version",
    )
    target_job_offer_id: UUID | None = Field(
        default=None,
        description="Optional target job offer ID; defaults to the source CV's job offer",
    )

    @field_validator("title", mode="before")
    @classmethod
    def normalize_title(cls, v: Any) -> str | None:
        return _normalize_optional_title(v)


class CVRefineTurn(BaseModel):
    """Single prior refinement turn for multi-turn inline block refinement."""

    instruction: str = Field(..., max_length=2000, description="Previous user instruction")
    change_summary: str = Field(
        default="", max_length=1000, description="Summary of changes applied in that turn"
    )

    model_config = ConfigDict(extra="ignore")


class CVRefineBlockRequest(BaseModel):
    """Payload to request AI refinement of a single CV section block."""

    block_id: str = Field(..., description="ID of the section block to refine")
    instruction: str = Field(..., description="User prompt or directive for refinement")
    current_block: CandidateSectionBlock | None = Field(
        default=None, description="Current content of the block if refining prior to save"
    )
    preview_only: bool = Field(
        default=False,
        description="When True, return refined block preview without committing to database",
    )
    item_index: int | None = Field(
        default=None,
        ge=0,
        description="Optional 0-based index of a single item (e.g. one project or job) to refine",
    )
    conversation_history: list[CVRefineTurn] = Field(
        default_factory=list,
        max_length=6,
        description="Optional prior turns in the current block refinement dialogue",
    )
    llm_provider: Literal["default", "local", "api", "ollama", "gemini", "openai"] = Field(
        default="default", description="Wybrany dostawca LLM do udoskonalenia bloku"
    )
    llm_model: str | None = Field(default=None, description="Opcjonalny konkretny model LLM")
    enable_thinking: bool | None = Field(
        default=None,
        description="Włącz tryb namysłu (reasoning / thinking); None używa ustawień modelu",
    )
    ai_model_id: UUID | None = Field(
        default=None,
        description="Opcjonalne ID modelu z bazy modeli AI wybranego jednorazowo do ulepszania",
    )


class CVRefineBlockResponse(BaseModel):
    """Response containing AI-refined section block."""

    block_id: str = Field(..., description="ID of the refined block")
    refined_block: CandidateSectionBlock = Field(..., description="Updated section block")
    change_explanation: str | None = Field(
        default=None, description="Short explanation of what AI changed and why"
    )
    applied: bool = Field(
        default=True, description="Whether the change was persisted to database (False in preview)"
    )
    version: CVVersionRead | None = Field(
        default=None, description="Updated CV version if modified in database"
    )


class CVVisualAuditRequest(BaseModel):
    """Payload to run a recruiter-perspective visual & content audit on compiled CV PDF."""

    layout_schema: CVLayoutSchema | None = Field(
        default=None,
        description="Optional unsaved layout schema from editor; defaults to saved CV version",
    )
    llm_provider: Literal["default", "local", "api", "ollama", "gemini", "openai"] = Field(
        default="default", description="Wybrany dostawca LLM do audytu"
    )
    llm_model: str | None = Field(default=None, description="Opcjonalny konkretny model LLM")
    enable_thinking: bool | None = Field(
        default=None,
        description="Włącz tryb namysłu (reasoning / thinking); None używa ustawień modelu",
    )
    ai_model_id: UUID | None = Field(
        default=None,
        description="Opcjonalne ID modelu z bazy modeli AI wybranego jednorazowo do audytu",
    )


class CVVisualAuditIssue(BaseModel):
    """Single actionable finding returned by CV visual/content audit."""

    severity: Literal["high", "medium", "low"] = Field(
        default="medium", description="Issue severity: high, medium, or low"
    )
    category: Literal["layout", "content", "ats", "clarity"] = Field(
        default="content", description="Issue category: layout, content, ats, or clarity"
    )
    section_id: str | None = Field(
        default=None, description="Optional target CV section ID (e.g. 'summary', 'projects')"
    )
    title: str = Field(..., description="Concise issue headline")
    description: str = Field(..., description="Concrete explanation of the problem and impact")
    suggested_instruction: str | None = Field(
        default=None,
        description="Ready-to-use instruction for inline AI section refinement",
    )

    model_config = ConfigDict(extra="ignore")


class CVVisualAuditLLMOutput(BaseModel):
    """Structured LLM output for CV visual and recruiter audit."""

    overall_verdict: str = Field(
        default="", description="2-3 sentence recruiter verdict on visual clarity and job fit"
    )
    visual_score: int = Field(
        default=75,
        ge=0,
        le=100,
        description="Overall recruiter readiness score (0-100)",
    )
    strengths: list[str] = Field(
        default_factory=list, description="Key strengths of the current CV"
    )
    issues: list[CVVisualAuditIssue] = Field(
        default_factory=list, description="Actionable issues prioritized by impact"
    )

    model_config = ConfigDict(extra="ignore")


class CVVisualAuditResponse(BaseModel):
    """API response for CV visual and recruiter audit."""

    overall_verdict: str = Field(..., description="Recruiter verdict summary")
    visual_score: int = Field(..., ge=0, le=100, description="Overall readiness score (0-100)")
    page_count: int = Field(..., ge=1, description="Number of compiled PDF pages")
    used_multimodal_pdf: bool = Field(
        default=False,
        description="True if the LLM inspected the compiled PDF multimodally",
    )
    strengths: list[str] = Field(default_factory=list, description="Key strengths")
    issues: list[CVVisualAuditIssue] = Field(default_factory=list, description="Actionable issues")
