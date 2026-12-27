"""Pydantic schemas for Job Offers and Recruitment Pipeline."""

import re
from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.inbox import (
    ExtractedJobPayload,
    SalaryPeriodType,
    _normalize_optional_http_url,
    _strip_optional_text,
)


def _validate_deadline(v: object) -> date | None:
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


def _normalize_llm_work_model(v: object) -> str | None:
    """Coerce empty or invalid work_model values returned by LLMs to None."""
    if v is None or not isinstance(v, str):
        return None
    clean = v.strip().lower()
    if clean in ("remote", "hybrid", "onsite"):
        return clean
    return None


_LLM_PLACEHOLDER_LITERALS = {
    "",
    "null",
    "none",
    "n/a",
    "brak",
    "nie podano",
    "unknown",
    "-",
}

_GENERIC_NON_CITY_TOKENS = {
    "remote",
    "zdalnie",
    "praca zdalna",
    "polska",
    "poland",
    "hybrid",
    "hybrydowo",
    "brak",
    "nie podano",
    "n/a",
    "null",
    "none",
    "unknown",
    "-",
}


def _clean_llm_optional_str(v: object) -> str | None:
    """Strip LLM optional string and convert placeholder literals to None."""
    if v is None or not isinstance(v, str):
        return None
    clean = v.strip()
    if clean.lower() in _LLM_PLACEHOLDER_LITERALS:
        return None
    return clean


def _coerce_llm_salary_int(v: object) -> int | None:
    """Parse positive salary integer from LLM output (supports '8 000', '8k', '10 tys.')."""
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        val = int(round(v))
        return val if val > 0 else None
    if isinstance(v, str):
        clean = v.strip().lower()
        if not clean or clean in _LLM_PLACEHOLDER_LITERALS:
            return None
        k_match = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:k\b|tys\.?\b)", clean)
        if k_match:
            num = float(k_match.group(1).replace(",", "."))
            val = int(round(num * 1000))
            return val if val > 0 else None
        normalized = re.sub(r"(?<=\d)[\s\u00a0](?=\d{3}\b)", "", clean)
        normalized = re.sub(r"(?<=\d),(?=\d{3}\b)", "", normalized)
        num_match = re.search(r"-?\d+(?:[.,]\d+)?", normalized)
        if not num_match:
            return None
        val = int(round(float(num_match.group(0).replace(",", "."))))
        return val if val > 0 else None
    return None


def _coerce_llm_salary_currency(v: object) -> str | None:
    """Normalize LLM currency tokens to ISO 3-letter codes."""
    if v is None or not isinstance(v, str):
        return None
    clean = v.strip().lower()
    if not clean or clean in _LLM_PLACEHOLDER_LITERALS:
        return None
    if clean in ("zł", "zl", "złotych", "zlotych", "złoty", "zloty", "pln"):
        return "PLN"
    if clean in ("€", "eur", "euro"):
        return "EUR"
    if clean in ("$", "usd"):
        return "USD"
    if clean in ("£", "gbp"):
        return "GBP"
    upper = clean.upper()
    if len(upper) == 3 and upper.isalpha():
        return upper
    return None


def _coerce_llm_salary_period(v: object) -> SalaryPeriodType | None:
    """Normalize LLM salary period tokens to month, day, or hour."""
    if v is None or not isinstance(v, str):
        return None
    clean = v.strip().lower()
    if not clean or clean in _LLM_PLACEHOLDER_LITERALS:
        return None
    if clean in (
        "month",
        "monthly",
        "mies.",
        "mies",
        "miesiąc",
        "miesiac",
        "miesięcznie",
        "miesiecznie",
        "msc",
        "per month",
        "m",
    ):
        return "month"
    if clean in (
        "day",
        "daily",
        "dzień",
        "dzien",
        "dziennie",
        "md",
        "dniówka",
        "dniowka",
        "per day",
        "d",
    ):
        return "day"
    if clean in (
        "hour",
        "hourly",
        "godz.",
        "godz",
        "godzina",
        "godzinę",
        "godzine",
        "h",
        "rbh",
        "per hour",
        "hr",
    ):
        return "hour"
    if "mies" in clean or "month" in clean or "msc" in clean:
        return "month"
    if "dzie" in clean or "day" in clean:
        return "day"
    if "godz" in clean or "hour" in clean or "rbh" in clean:
        return "hour"
    return None


def _coerce_llm_locations(v: object) -> list[str]:
    """Normalize LLM location tokens, drop generic non-city placeholders, and dedupe."""
    if v is None:
        return []
    if isinstance(v, str):
        raw_items = [part.strip() for part in re.split(r"[,;/]", v)]
    elif isinstance(v, list):
        raw_items = [str(item).strip() for item in v if item is not None]
    else:
        return []

    result: list[str] = []
    seen: set[str] = set()
    for item in raw_items:
        clean = item.strip()
        if not clean:
            continue
        key = clean.lower()
        if key in _GENERIC_NON_CITY_TOKENS or key in seen:
            continue
        seen.add(key)
        result.append(clean)
    return result


JobStatusType = Literal[
    "inbox",
    "parsing",
    "failed_parsing",
    "ready",
    "applied",
    "interview",
    "rejected",
    "offer",
    "archived",
]
WorkModelType = Literal["remote", "hybrid", "onsite"]
JobPortalType = Literal["justjoin", "pracuj", "nofluffjobs", "linkedin", "theprotocol", "generic"]
JobLanguageType = Literal["pl", "en"]


class JobMatchEvidence(BaseModel):
    """Single requirement-to-evidence mapping entry in a job match report."""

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


class JobMatchReportLLMOutput(BaseModel):
    """Structured candidate-to-offer fit analysis generated by LLM."""

    overall_score: int = Field(
        default=0,
        ge=0,
        le=100,
        description="Estimated alignment score (0-100) between candidate profile and job offer",
    )
    positioning_summary: str = Field(
        default="",
        description="1-2 sentence Polish summary of candidate fit and positioning strategy",
    )
    matched_keywords: list[str] = Field(
        default_factory=list,
        description="Key ATS keywords and technologies matched from candidate profile",
    )
    missing_requirements: list[str] = Field(
        default_factory=list,
        description="Requirements from the job offer missing or weak in candidate profile",
    )
    requirement_mappings: list[JobMatchEvidence] = Field(
        default_factory=list,
        description="Mapping of top 4-8 job requirements to concrete candidate evidence",
    )
    recommendations: list[str] = Field(
        default_factory=list,
        description="2-3 actionable Polish recommendations for CV tailoring or interview prep",
    )

    model_config = ConfigDict(extra="ignore")


class JobMatchReport(JobMatchReportLLMOutput):
    """Persisted candidate-to-offer fit report with generation timestamp."""

    generated_at: datetime | None = Field(
        default=None,
        description="UTC timestamp when this match report was computed against candidate profile",
    )

    model_config = ConfigDict(extra="ignore")


class StructuredJobData(BaseModel):
    """Structured requirements and summary attributes parsed by AI."""

    role_summary: str | None = Field(default=None, description="Concise summary of the role")
    must_have: list[str] = Field(
        default_factory=list, description="Must-have requirements and key skills"
    )
    nice_to_have: list[str] = Field(
        default_factory=list, description="Nice-to-have or optional qualifications"
    )
    tech_stack: list[str] = Field(
        default_factory=list, description="Technologies, frameworks, and tools mentioned"
    )
    benefits: list[str] = Field(
        default_factory=list, description="Key perks, benefits, and employment terms"
    )
    experience_level: str | None = Field(
        default=None, description="Seniority level (e.g. Junior, Mid, Senior, Lead)"
    )

    model_config = ConfigDict(extra="ignore")


class JobParsingLLMOutput(BaseModel):
    """Strict Pydantic v2 Structured Output schema for full AI job parsing."""

    role_summary: str | None = Field(default=None, description="Concise 2-sentence summary of role")
    must_have: list[str] = Field(
        default_factory=list, description="Must-have requirements and key skills"
    )
    nice_to_have: list[str] = Field(
        default_factory=list, description="Nice-to-have or optional qualifications"
    )
    tech_stack: list[str] = Field(
        default_factory=list, description="Specific technologies, frameworks, and tools"
    )
    benefits: list[str] = Field(
        default_factory=list, description="Key employment perks and benefits"
    )
    experience_level: str | None = Field(
        default=None, description="Normalized seniority level (Intern, Junior, Mid, Senior, Lead)"
    )
    work_model: WorkModelType | None = Field(
        default=None, description="Work model classification: remote, hybrid, or onsite"
    )
    work_model_details: str | None = Field(
        default=None, description="Concise factual office attendance schedule or null"
    )
    application_deadline: str | None = Field(
        default=None, description="Application deadline in YYYY-MM-DD format or null"
    )
    company_name: str | None = Field(default=None, description="Hiring company name")
    role_title: str | None = Field(default=None, description="Cleaned role title")
    salary_min: int | None = Field(
        default=None, description="Explicit minimum salary integer or null"
    )
    salary_max: int | None = Field(
        default=None, description="Explicit maximum salary integer or null"
    )
    salary_currency: str | None = Field(
        default=None, description="3-letter currency code (PLN, EUR, USD, GBP) or null"
    )
    salary_period: SalaryPeriodType | None = Field(
        default=None, description="Salary period: month, day, hour, or null"
    )
    locations: list[str] = Field(
        default_factory=list, description="Office city names mentioned in the offer"
    )
    contract_type: str | None = Field(
        default=None, description="Contract type (B2B, UoP, UZ, UoD) or null"
    )

    @field_validator("work_model", mode="before")
    @classmethod
    def coerce_work_model(cls, v: object) -> str | None:
        """Normalize empty or non-literal LLM work_model outputs to None."""
        return _normalize_llm_work_model(v)

    @field_validator("salary_min", "salary_max", mode="before")
    @classmethod
    def coerce_salary_bound(cls, v: object) -> int | None:
        return _coerce_llm_salary_int(v)

    @field_validator("salary_currency", mode="before")
    @classmethod
    def coerce_salary_currency(cls, v: object) -> str | None:
        return _coerce_llm_salary_currency(v)

    @field_validator("salary_period", mode="before")
    @classmethod
    def coerce_salary_period(cls, v: object) -> SalaryPeriodType | None:
        return _coerce_llm_salary_period(v)

    @field_validator("locations", mode="before")
    @classmethod
    def coerce_locations(cls, v: object) -> list[str]:
        return _coerce_llm_locations(v)

    @field_validator("company_name", "role_title", "contract_type", mode="before")
    @classmethod
    def clean_optional_strings(cls, v: object) -> str | None:
        return _clean_llm_optional_str(v)

    @model_validator(mode="after")
    def normalize_salary_order(self) -> "JobParsingLLMOutput":
        if (
            self.salary_min is not None
            and self.salary_max is not None
            and self.salary_min > self.salary_max
        ):
            self.salary_min, self.salary_max = self.salary_max, self.salary_min
        return self

    model_config = ConfigDict(extra="ignore")


class JobParsingMicroLLMOutput(BaseModel):
    """Strict Pydantic v2 Structured Output schema for Micro-AI hybrid job parsing."""

    role_summary: str = Field(..., description="Concise 2-sentence summary of the role")
    experience_level: str | None = Field(
        default=None, description="Normalized seniority level (Intern, Junior, Mid, Senior, Lead)"
    )
    work_model: WorkModelType | None = Field(
        default=None, description="Work model classification: remote, hybrid, or onsite"
    )
    work_model_details: str | None = Field(
        default=None, description="Concise factual office attendance schedule or null"
    )

    @field_validator("work_model", mode="before")
    @classmethod
    def coerce_work_model(cls, v: object) -> str | None:
        """Normalize empty or non-literal LLM work_model outputs to None."""
        return _normalize_llm_work_model(v)

    model_config = ConfigDict(extra="ignore")


class JobOfferBase(BaseModel):
    """Base fields shared across Job Offer operations."""

    source_url: str | None = Field(default=None, description="Original URL of the job posting")
    source_portal: JobPortalType = Field(
        default="generic", description="Portal origin of the offer"
    )
    source_name: str | None = Field(
        default=None,
        max_length=255,
        description="Custom human-readable source name (e.g. 'Facebook', tab title)",
    )
    company_name: str | None = Field(default=None, description="Hiring company name")
    role_title: str | None = Field(default=None, description="Position / job title")
    status: JobStatusType = Field(default="inbox", description="Pipeline status")
    error_message: str | None = Field(
        default=None, description="Error message if AI parsing failed"
    )
    language: JobLanguageType = Field(
        default="pl", description="Primary language of the offer: pl or en"
    )
    work_model: WorkModelType | None = Field(
        default=None, description="Work model classification: remote, hybrid, or onsite"
    )
    work_model_details: str | None = Field(
        default=None, description="Detailed terms of remote / hybrid arrangement"
    )
    locations: list[str] = Field(
        default_factory=list, description="List of normalized locations / office cities"
    )
    tags: list[str] = Field(
        default_factory=list, description="Custom tags assigned by user to this offer"
    )
    location_raw: str | None = Field(
        default=None, description="Raw location string from the source posting"
    )
    application_deadline: date | None = Field(
        default=None, description="Application submission deadline date"
    )
    applied_at: datetime | None = Field(
        default=None, description="Exact timestamp when application was submitted"
    )
    salary_min: int | None = Field(
        default=None, description="Minimum compensation in specified currency"
    )
    salary_max: int | None = Field(
        default=None, description="Maximum compensation in specified currency"
    )
    salary_currency: str | None = Field(
        default="PLN", description="Currency of salary range, defaults to PLN"
    )
    salary_period: SalaryPeriodType | None = Field(
        default="month", description="Compensation period: month, day, or hour"
    )
    contract_type: str | None = Field(default=None, description="Type of contract: B2B, UoP, etc.")
    rating: int = Field(default=1, ge=1, le=5, description="Offer priority/rating (1-5)")
    notes: str | None = Field(
        default=None, description="Personal candidate notes regarding this offer"
    )

    @field_validator("application_deadline", mode="before")
    @classmethod
    def parse_deadline(cls, v: object) -> date | None:
        return _validate_deadline(v)


class JobOfferCreate(JobOfferBase):
    """Schema for creating a new Job Offer record."""

    raw_payload: ExtractedJobPayload = Field(
        ..., description="Raw ingestion payload received from extension"
    )
    structured_data: StructuredJobData | None = Field(
        default=None, description="AI-normalized requirements and summary attributes"
    )


class JobOfferManualCreate(BaseModel):
    """Schema for manually creating a job offer from outside supported portals."""

    role_title: str | None = Field(default=None, max_length=255)
    company_name: str | None = Field(default=None, max_length=255)
    salary_min: int | None = Field(default=None, ge=0)
    salary_max: int | None = Field(default=None, ge=0)
    salary_currency: str | None = Field(default=None, max_length=10)
    salary_period: SalaryPeriodType | None = Field(default=None)
    rating: int = Field(default=1, ge=1, le=5)
    description_text: str = Field(default="")
    source_url: str | None = Field(default=None)
    source_name: str | None = Field(default=None, max_length=255)
    notes: str | None = Field(default=None)

    @field_validator("role_title", "company_name", "source_name", "notes", mode="before")
    @classmethod
    def strip_optional_fields(cls, v: object) -> str | None:
        return _strip_optional_text(v)

    @field_validator("description_text", mode="before")
    @classmethod
    def strip_description(cls, v: object) -> str:
        if v is None:
            return ""
        return str(v).strip()

    @field_validator("source_url", mode="before")
    @classmethod
    def validate_source_url(cls, v: object) -> str | None:
        return _normalize_optional_http_url(v)

    @field_validator("salary_currency", mode="before")
    @classmethod
    def normalize_currency(cls, v: object) -> str | None:
        cleaned = _strip_optional_text(v)
        return cleaned.upper() if cleaned else None

    @field_validator("salary_period", mode="before")
    @classmethod
    def normalize_period(cls, v: object) -> object:
        if isinstance(v, str) and not v.strip():
            return None
        return v

    @model_validator(mode="after")
    def validate_manual_offer(self) -> "JobOfferManualCreate":
        if (
            self.salary_min is not None
            and self.salary_max is not None
            and self.salary_min > self.salary_max
        ):
            raise ValueError("Minimalne wynagrodzenie nie może być większe niż maksymalne.")
        if not (self.description_text.strip() or self.role_title):
            raise ValueError("Podaj opis oferty lub nazwę stanowiska.")
        return self


class JobOfferUpdate(BaseModel):
    """Schema for updating an existing Job Offer (all fields optional)."""

    source_url: str | None = None
    source_portal: JobPortalType | None = None
    source_name: str | None = Field(default=None, max_length=255)
    company_name: str | None = None
    role_title: str | None = None
    status: JobStatusType | None = None
    error_message: str | None = None
    language: JobLanguageType | None = None
    work_model: WorkModelType | None = None
    work_model_details: str | None = None
    locations: list[str] | None = None
    tags: list[str] | None = None
    location_raw: str | None = None
    application_deadline: date | None = None
    applied_at: datetime | None = None
    salary_min: int | None = None
    salary_max: int | None = None
    salary_currency: str | None = None
    salary_period: SalaryPeriodType | None = None
    contract_type: str | None = None
    rating: int | None = Field(default=None, ge=1, le=5, description="Offer priority/rating (1-5)")
    structured_data: StructuredJobData | None = None
    notes: str | None = None

    @field_validator("source_url", mode="before")
    @classmethod
    def validate_source_url(cls, v: object) -> str | None:
        return _normalize_optional_http_url(v)

    @field_validator("source_name", mode="before")
    @classmethod
    def strip_source_name(cls, v: object) -> str | None:
        return _strip_optional_text(v)

    @field_validator("application_deadline", mode="before")
    @classmethod
    def parse_deadline(cls, v: object) -> date | None:
        return _validate_deadline(v)


class JobOfferSummaryRead(JobOfferBase):
    """Lightweight schema for listing Job Offers without raw_payload."""

    id: UUID = Field(..., description="Unique job offer identifier")
    structured_data: StructuredJobData | None = Field(
        default=None, description="AI-parsed attributes and requirements breakdown"
    )
    match_report: JobMatchReport | None = Field(
        default=None,
        description="Candidate-to-offer fit analysis computed during parsing or manual refresh",
    )
    created_at: datetime = Field(..., description="Creation timestamp")
    updated_at: datetime = Field(..., description="Last update timestamp")
    next_interview_at: datetime | None = Field(
        default=None,
        description="Scheduled timestamp of the next upcoming recruitment interview event",
    )

    model_config = ConfigDict(from_attributes=True)


class JobOfferRead(JobOfferSummaryRead):
    """Schema for reading a Job Offer from the API."""

    raw_payload: ExtractedJobPayload = Field(
        ..., description="Raw ingestion payload preserved for audit"
    )


class JobBatchStatusUpdate(BaseModel):
    """Schema for batch status update of multiple job offers."""

    job_ids: list[UUID] = Field(..., min_length=1, description="List of job offer UUIDs to update")
    status: JobStatusType = Field(..., description="Target status for all specified offers")


class JobBatchDelete(BaseModel):
    """Schema for batch deletion of multiple job offers."""

    job_ids: list[UUID] = Field(..., min_length=1, description="List of job offer UUIDs to delete")


class JobBatchResult(BaseModel):
    """Response schema summarizing batch operation outcome."""

    affected_count: int = Field(
        ..., description="Number of job offers successfully updated or deleted"
    )
