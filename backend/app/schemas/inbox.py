"""Pydantic schemas for Browser Extension inbox ingestion."""

import re
from datetime import date, datetime
from typing import Literal
from urllib.parse import urlparse
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SourcePortalType = Literal[
    "justjoin", "pracuj", "nofluffjobs", "linkedin", "theprotocol", "generic"
]
WorkModelType = Literal["remote", "hybrid", "onsite"]
SalaryPeriodType = Literal["month", "day", "hour"]

_HOST_PORT_RE = re.compile(r"^([a-zA-Z0-9.-]+):(\d+)(?:[/?#].*)?$")
_SCHEME_PREFIX_RE = re.compile(r"^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$")


def _normalize_optional_http_url(v: object) -> str | None:
    """Trim optional URL, auto-prefix https:// for bare domains, and enforce http/https."""
    if v is None:
        return None
    if not isinstance(v, str):
        raise ValueError("Nieprawidłowy format adresu URL.")
    clean = v.strip()
    if not clean:
        return None
    if any(ch.isspace() for ch in clean):
        raise ValueError("Adres URL nie może zawierać spacji.")

    if "://" in clean:
        scheme = clean.split("://", 1)[0].lower()
        if scheme not in ("http", "https"):
            raise ValueError("Dozwolone są wyłącznie adresy http:// lub https://.")
        candidate = clean
    else:
        host_port_match = _HOST_PORT_RE.match(clean)
        if host_port_match and (
            "." in host_port_match.group(1) or host_port_match.group(1).lower() == "localhost"
        ):
            candidate = f"https://{clean}"
        else:
            scheme_match = _SCHEME_PREFIX_RE.match(clean)
            if scheme_match:
                raise ValueError("Dozwolone są wyłącznie adresy http:// lub https://.")
            if "." not in clean:
                raise ValueError("Podaj poprawny adres URL (np. https://example.com).")
            candidate = f"https://{clean}"

    parsed = urlparse(candidate)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        raise ValueError("Podaj poprawny adres URL (http:// lub https://).")
    return candidate


def _strip_optional_text(v: object) -> str | None:
    """Strip optional string values and coerce empty strings to None."""
    if v is None:
        return None
    if not isinstance(v, str):
        return str(v).strip() or None
    clean = v.strip()
    return clean or None


class ExtractorDiagnosticMetadata(BaseModel):
    """Diagnostic metadata emitted by browser extractors."""

    page_title: str | None = Field(default=None, description="HTML title of the posting page")
    extracted_at: str | None = Field(default=None, description="ISO timestamp of DOM extraction")
    extractor_version: str | None = Field(
        default=None, description="Version of the DOM extractor script"
    )
    raw_selectors: list[str] = Field(
        default_factory=list, description="CSS selectors that matched elements"
    )
    extra_info: str | None = Field(default=None, description="Additional diagnostic context")

    model_config = ConfigDict(extra="ignore")


class ExtractedJobPayload(BaseModel):
    """Payload sent by the Chrome extension when capturing a job offer."""

    source_url: str | None = Field(
        default=None,
        description="Canonical URL of the job posting (optional for generic/manual entries)",
    )
    source_portal: SourcePortalType = Field(
        ..., description="Identifier of the portal extractor used"
    )
    source_name: str | None = Field(
        default=None,
        max_length=255,
        description="Custom human-readable source name (e.g. 'Facebook', tab title)",
    )
    title: str | None = Field(default=None, description="Job title / position name")
    company: str | None = Field(default=None, description="Hiring company name")
    location_raw: str | None = Field(
        default=None, description="Unmodified location string from the posting"
    )
    locations: list[str] = Field(
        default_factory=list, description="Normalized list of office cities"
    )
    work_model: WorkModelType | None = Field(
        default=None, description="Normalized work model: remote, hybrid, or onsite"
    )
    work_model_details: str | None = Field(
        default=None, description="Additional work model specifications (e.g. 2 days onsite/mo)"
    )
    salary_raw: str | None = Field(
        default=None, description="Raw compensation string as presented on the page"
    )
    salary_min: int | None = Field(default=None, description="Lower bound of salary range")
    salary_max: int | None = Field(default=None, description="Upper bound of salary range")
    salary_currency: str | None = Field(
        default="PLN", description="Currency symbol or code, defaults to PLN"
    )
    salary_period: SalaryPeriodType | None = Field(
        default="month", description="Compensation period: month, day, or hour"
    )
    description_html: str | None = Field(
        default=None, description="Sanitized HTML snippet of the job description"
    )
    description_text: str = Field(
        default="", description="Clean plain text content of the job offer description"
    )
    requirements_raw: list[str] = Field(
        default_factory=list, description="Extracted requirement bullet points"
    )
    tech_stack_raw: list[str] = Field(
        default_factory=list, description="Extracted tech stack items from job board tags"
    )
    must_have_raw: list[str] = Field(
        default_factory=list, description="Extracted must-have requirements"
    )
    nice_to_have_raw: list[str] = Field(
        default_factory=list, description="Extracted nice-to-have requirements"
    )
    benefits_raw: list[str] = Field(
        default_factory=list, description="Extracted employment benefits"
    )
    experience_level_raw: str | None = Field(
        default=None, description="Raw seniority/experience level from portal"
    )
    contract_type_raw: str | None = Field(default=None, description="Raw contract type from portal")
    application_deadline: date | None = Field(
        default=None, description="Application submission deadline date"
    )
    notes: str | None = Field(
        default=None, description="Optional custom notes entered in the extension popup"
    )
    rating: int = Field(default=1, ge=1, le=5, description="Offer priority/rating (1-5)")
    custom_metadata: ExtractorDiagnosticMetadata | None = Field(
        default=None, description="Extractor-specific diagnostic metadata"
    )

    @field_validator("source_name", mode="before")
    @classmethod
    def clean_source_name(cls, v: object) -> str | None:
        return _strip_optional_text(v)

    @field_validator("source_url", mode="before")
    @classmethod
    def validate_source_url(cls, v: object) -> str | None:
        return _normalize_optional_http_url(v)

    @field_validator("application_deadline", mode="before")
    @classmethod
    def parse_deadline(cls, v: object) -> date | None:
        if not v:
            return None
        if isinstance(v, date) and not isinstance(v, datetime):
            return v
        if isinstance(v, datetime):
            return v.date()
        if isinstance(v, str):
            clean = v.split("T")[0].split(" ")[0].strip()
            if not clean:
                return None
            try:
                if "." in clean:
                    return datetime.strptime(clean, "%d.%m.%Y").date()
                if "-" in clean:
                    return datetime.strptime(clean, "%Y-%m-%d").date()
            except (ValueError, TypeError):
                return None
        return None

    @model_validator(mode="after")
    def validate_source_requirements(self) -> "ExtractedJobPayload":
        if self.source_portal != "generic" and not self.source_url:
            raise ValueError(
                "Adres URL oferty (source_url) jest wymagany dla obsługiwanych portali."
            )
        if self.source_portal == "generic" and self.source_url is None:
            if not self.description_text.strip() and not (self.title or "").strip():
                raise ValueError("Podaj opis oferty lub nazwę stanowiska.")
        return self

    model_config = ConfigDict(extra="ignore")


class InboxCheckResponse(BaseModel):
    """Response returned when querying whether an offer URL is already captured."""

    exists: bool = Field(
        ..., description="Whether the canonicalized URL already exists in database"
    )
    job_id: UUID | None = Field(default=None, description="ID of existing job offer if found")
    status: str | None = Field(default=None, description="Current pipeline status of the job offer")
    role_title: str | None = Field(default=None, description="Role title if already exists")
    company_name: str | None = Field(default=None, description="Company name if already exists")

    model_config = ConfigDict(from_attributes=True)


class InboxResponse(BaseModel):
    """Acknowledgement returned to the extension after queueing an offer."""

    id: UUID = Field(..., description="Unique UUID assigned to the created job offer")
    status: str = Field(
        default="inbox", description="Initial status of the job offer in the pipeline"
    )
    message: str = Field(
        default="Offer received and queued for processing",
        description="User-readable status message",
    )
    created_at: datetime = Field(
        default_factory=datetime.utcnow, description="Timestamp of ingestion"
    )

    model_config = ConfigDict(from_attributes=True)
