"""Pydantic schemas for Job Offers and Recruitment Pipeline."""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.inbox import ExtractedJobPayload, SalaryPeriodType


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

    @field_validator("work_model", mode="before")
    @classmethod
    def coerce_work_model(cls, v: object) -> str | None:
        """Normalize empty or non-literal LLM work_model outputs to None."""
        return _normalize_llm_work_model(v)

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

    source_url: str = Field(..., description="Original URL of the job posting")
    source_portal: JobPortalType = Field(
        default="generic", description="Portal origin of the offer"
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


class JobOfferUpdate(BaseModel):
    """Schema for updating an existing Job Offer (all fields optional)."""

    source_url: str | None = None
    source_portal: JobPortalType | None = None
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
