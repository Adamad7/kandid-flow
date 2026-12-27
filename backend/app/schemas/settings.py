"""Pydantic schemas for Application Settings and Configuration."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.services.cv_prompts import DEFAULT_CV_GENERATION_SYSTEM_PROMPT

AutoParseModeType = Literal[
    "auto_ollama_fallback_api", "auto_ollama_only", "auto_api_only", "manual"
]
ApiProviderType = Literal["gemini", "openai", "openrouter"]
ReasoningEffortType = Literal["low", "medium", "high"]
RoutingModeType = Literal["fallback", "local", "cloud"]
AITaskType = Literal[
    "job_parsing",
    "job_matching",
    "cv_generation",
    "cv_refinement",
    "knowledge_base_parsing",
]
AIModelKindType = Literal["local", "cloud"]
AIModelProviderType = Literal["ollama", "gemini", "openai", "openrouter"]


def _validate_kind_provider_and_context(
    kind: AIModelKindType,
    provider: AIModelProviderType,
    context_window: int,
) -> None:
    """Validate kind/provider pairing and context window bounds."""
    if kind == "local" and provider != "ollama":
        raise ValueError("Model lokalny musi używać dostawcy 'ollama'.")
    if kind == "cloud" and provider not in ("gemini", "openai", "openrouter"):
        raise ValueError("Model chmurowy musi używać dostawcy 'gemini', 'openai' lub 'openrouter'.")
    if kind == "local" and context_window > 131072:
        raise ValueError("Maksymalne okno kontekstu dla modelu lokalnego to 131072 tokenów.")


class AIModelBase(BaseModel):
    """Base schema for a registered AI model in the model database."""

    name: str | None = Field(
        default=None,
        max_length=100,
        description="Własna nazwa modelu (maks. 100 znaków; domyślnie nazwa modelu)",
    )
    kind: AIModelKindType = Field(..., description="Rodzaj modelu: local lub cloud")
    provider: AIModelProviderType = Field(
        ..., description="Dostawca modelu: ollama, gemini, openai lub openrouter"
    )
    model_id: str = Field(
        ...,
        min_length=1,
        max_length=150,
        description=(
            "Techniczny identyfikator modelu "
            "(np. gemini-3.8-flash, qwen2.5:14b, deepseek/deepseek-v4.1-flash-1214)"
        ),
    )
    base_url: str | None = Field(
        default=None,
        description="Opcjonalny adres URL instancji Ollama dla tego modelu",
    )
    context_window: int = Field(
        default=32768,
        ge=2048,
        le=2000000,
        description="Rozmiar okna kontekstowego w tokenach",
    )
    enable_thinking: bool = Field(
        default=False,
        description="Włącz tryb namysłu (reasoning / thinking) jeśli obsługiwany",
    )
    reasoning_effort: ReasoningEffortType = Field(
        default="medium",
        description="Poziom wysiłku rozumowania (low, medium, high)",
    )
    thinking_budget: int | None = Field(
        default=None,
        ge=0,
        description="Opcjonalny budżet tokenów rozumowania",
    )

    @field_validator("name", "base_url", mode="before")
    @classmethod
    def normalize_optional_str(cls, v: object) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        return s if s else None

    @field_validator("model_id", mode="before")
    @classmethod
    def normalize_model_id(cls, v: object) -> str:
        if v is None:
            raise ValueError("Identyfikator modelu nie może być pusty.")
        s = str(v).strip()
        if not s:
            raise ValueError("Identyfikator modelu nie może być pusty.")
        return s

    @model_validator(mode="after")
    def validate_model_consistency(self) -> "AIModelBase":
        _validate_kind_provider_and_context(self.kind, self.provider, self.context_window)
        if not self.name:
            self.name = self.model_id[:100]
        return self


class AIModelCreate(AIModelBase):
    """Schema for creating a new AI model entry in the model database."""

    is_verified: bool = Field(
        default=False,
        description="Czy model przeszedł pomyślny test komunikacji przed zapisem",
    )
    verification_message: str | None = Field(
        default=None,
        description="Opcjonalny komunikat z testu weryfikacyjnego",
    )


class AIModelUpdate(BaseModel):
    """Schema for updating an existing AI model entry."""

    name: str | None = Field(default=None, max_length=100)
    kind: AIModelKindType | None = None
    provider: AIModelProviderType | None = None
    model_id: str | None = Field(default=None, min_length=1, max_length=150)
    base_url: str | None = None
    context_window: int | None = Field(default=None, ge=2048, le=2000000)
    enable_thinking: bool | None = None
    reasoning_effort: ReasoningEffortType | None = None
    thinking_budget: int | None = Field(default=None, ge=0)
    is_verified: bool | None = None
    verification_message: str | None = None

    @field_validator("name", "base_url", "verification_message", mode="before")
    @classmethod
    def normalize_optional_str(cls, v: object) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        return s if s else None

    @field_validator("model_id", mode="before")
    @classmethod
    def normalize_model_id(cls, v: object) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        if not s:
            raise ValueError("Identyfikator modelu nie może być pusty.")
        return s


class AIModelRead(BaseModel):
    """Schema for reading an AI model entry from the model database."""

    id: UUID
    name: str
    kind: AIModelKindType
    provider: AIModelProviderType
    model_id: str
    base_url: str | None = None
    context_window: int
    enable_thinking: bool
    reasoning_effort: ReasoningEffortType
    thinking_budget: int | None = None
    is_verified: bool
    verification_message: str | None = None
    verified_at: datetime | None = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AIModelTestRequest(BaseModel):
    """Request payload to test communication with a local or cloud AI model."""

    kind: AIModelKindType
    provider: AIModelProviderType
    model_id: str = Field(..., min_length=1, max_length=150)
    base_url: str | None = None
    context_window: int | None = Field(default=None, ge=2048, le=2000000)
    enable_thinking: bool = False
    reasoning_effort: ReasoningEffortType | None = None
    thinking_budget: int | None = Field(default=None, ge=0)

    @field_validator("model_id", mode="before")
    @classmethod
    def normalize_model_id(cls, v: object) -> str:
        s = str(v or "").strip()
        if not s:
            raise ValueError("Identyfikator modelu nie może być pusty.")
        return s

    @field_validator("base_url", mode="before")
    @classmethod
    def normalize_base_url(cls, v: object) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        return s if s else None

    @model_validator(mode="after")
    def validate_pair(self) -> "AIModelTestRequest":
        _validate_kind_provider_and_context(
            self.kind,
            self.provider,
            self.context_window or 32768,
        )
        return self


class LocalModelConfig(BaseModel):
    """Configuration for local Ollama LLM execution."""

    model: str = Field(default="qwen2.5:14b", description="Model identifier for local Ollama")
    context_window: int = Field(
        default=32768,
        ge=2048,
        le=131072,
        description="Context window size in tokens for local execution",
    )
    enable_thinking: bool = Field(
        default=False, description="Enable thinking / reasoning mode if supported"
    )
    reasoning_effort: ReasoningEffortType = Field(
        default="medium", description="Reasoning effort level (low, medium, high)"
    )
    thinking_budget: int | None = Field(
        default=None, description="Maximum reasoning tokens budget if supported"
    )


class CloudModelConfig(BaseModel):
    """Configuration for Cloud LLM execution (Gemini, OpenAI, or OpenRouter)."""

    provider: ApiProviderType = Field(
        default="gemini", description="Cloud LLM provider (gemini, openai, or openrouter)"
    )
    model: str = Field(
        default="gemini-3.8-flash", description="Model identifier for cloud LLM provider"
    )
    context_window: int = Field(
        default=32768,
        ge=2048,
        le=2000000,
        description="Context window size in tokens for cloud execution",
    )
    enable_thinking: bool = Field(
        default=False, description="Enable thinking / reasoning mode if supported"
    )
    reasoning_effort: ReasoningEffortType = Field(
        default="medium", description="Reasoning effort level (low, medium, high)"
    )
    thinking_budget: int | None = Field(
        default=None, description="Maximum reasoning tokens budget if supported"
    )


class TaskModelConfig(BaseModel):
    """Configuration and model assignment for an individual AI task."""

    primary_model_id: UUID | None = Field(
        default=None,
        description="Główny model z bazy modeli AI przypisany do tej akcji",
    )
    fallback_model_id: UUID | None = Field(
        default=None,
        description="Opcjonalny zapasowy model z bazy modeli AI dla tej akcji",
    )
    routing_mode: RoutingModeType = Field(
        default="fallback",
        description="Execution routing strategy: fallback (local then cloud), local, or cloud",
    )
    local_model: LocalModelConfig = Field(default_factory=LocalModelConfig)
    cloud_model: CloudModelConfig = Field(default_factory=CloudModelConfig)
    local_test_passed: bool = Field(
        default=False, description="Status of the last local connectivity test for this task"
    )
    local_test_message: str | None = Field(
        default=None, description="Feedback message from last local test"
    )
    cloud_test_passed: bool = Field(
        default=False, description="Status of the last cloud connectivity test for this task"
    )
    cloud_test_message: str | None = Field(
        default=None, description="Feedback message from last cloud test"
    )
    system_prompt: str | None = Field(
        default=None,
        max_length=12000,
        description="Optional custom system prompt override for this AI task (None uses default)",
    )

    @field_validator("primary_model_id", "fallback_model_id", mode="before")
    @classmethod
    def normalize_optional_uuid(cls, v: object) -> object:
        if v is None or v == "":
            return None
        return v

    @model_validator(mode="after")
    def deduplicate_fallback(self) -> "TaskModelConfig":
        if self.fallback_model_id is not None and self.fallback_model_id == self.primary_model_id:
            self.fallback_model_id = None
        return self

    @field_validator("system_prompt", mode="before")
    @classmethod
    def normalize_system_prompt(cls, v: object) -> str | None:
        if v is None:
            return None
        if not isinstance(v, str):
            stripped = str(v).strip()
            return stripped if stripped else None
        stripped = v.strip()
        return stripped if stripped else None


class AITasksConfig(BaseModel):
    """Per-task AI routing and model configurations across all system functions."""

    job_parsing: TaskModelConfig = Field(default_factory=TaskModelConfig)
    job_matching: TaskModelConfig = Field(default_factory=TaskModelConfig)
    cv_generation: TaskModelConfig = Field(default_factory=TaskModelConfig)
    cv_refinement: TaskModelConfig = Field(default_factory=TaskModelConfig)
    knowledge_base_parsing: TaskModelConfig = Field(default_factory=TaskModelConfig)


def create_default_tasks_config(
    ollama_model: str = "qwen2.5:14b",
    api_provider: ApiProviderType = "gemini",
    api_model: str = "gemini-3.8-flash",
) -> AITasksConfig:
    """Create default per-task configuration initialized with specified models."""

    def _create_task() -> TaskModelConfig:
        return TaskModelConfig(
            routing_mode="fallback",
            local_model=LocalModelConfig(
                model=ollama_model,
                context_window=32768,
                enable_thinking=False,
                reasoning_effort="medium",
                thinking_budget=None,
            ),
            cloud_model=CloudModelConfig(
                provider=api_provider,
                model=api_model,
                context_window=32768,
                enable_thinking=False,
                reasoning_effort="medium",
                thinking_budget=None,
            ),
        )

    return AITasksConfig(
        job_parsing=_create_task(),
        job_matching=_create_task(),
        cv_generation=_create_task(),
        cv_refinement=_create_task(),
        knowledge_base_parsing=_create_task(),
    )


class AppSettingsBase(BaseModel):
    """Base fields for runtime application settings (non-secret only)."""

    auto_parse_mode: AutoParseModeType = Field(
        default="auto_ollama_fallback_api",
        description="LLM normalization execution mode",
    )
    ollama_base_url: str = Field(
        default="http://host.docker.internal:11434",
        description="Base URL for local Ollama instance",
    )
    ollama_model: str = Field(
        default="qwen2.5:14b",
        description="Model identifier to use on Ollama",
    )
    api_provider: ApiProviderType = Field(
        default="gemini",
        description="Cloud LLM provider for fallback",
    )
    api_model: str = Field(
        default="gemini-3.8-flash",
        description="Model identifier for cloud LLM provider",
    )
    tasks_config: AITasksConfig = Field(
        default_factory=AITasksConfig,
        description="Per-task AI routing and model configurations",
    )


class AppSettingsUpdate(BaseModel):
    """Schema for updating application settings."""

    auto_parse_mode: AutoParseModeType | None = None
    ollama_base_url: str | None = None
    ollama_model: str | None = None
    api_provider: ApiProviderType | None = None
    api_model: str | None = None
    tasks_config: AITasksConfig | None = None


class AppSettingsRead(AppSettingsBase):
    """Schema for reading application settings."""

    id: int = Field(default=1, description="Singleton settings ID")
    updated_at: datetime = Field(..., description="Timestamp of last settings modification")
    has_gemini_api_key: bool = Field(
        default=False, description="Whether a valid GEMINI_API_KEY is configured in .env"
    )
    has_openai_api_key: bool = Field(
        default=False, description="Whether a valid OPENAI_API_KEY is configured in .env"
    )
    has_openrouter_api_key: bool = Field(
        default=False, description="Whether a valid OPENROUTER_API_KEY is configured in .env"
    )
    default_cv_generation_system_prompt: str = Field(
        default=DEFAULT_CV_GENERATION_SYSTEM_PROMPT,
        description="Built-in default system prompt for CV generation",
    )
    models: list[AIModelRead] = Field(
        default_factory=list,
        description="Lista modeli AI zarejestrowanych w bazie modeli",
    )

    model_config = ConfigDict(from_attributes=True)


class OllamaTestRequest(BaseModel):
    """Request payload to test local Ollama connectivity."""

    ollama_base_url: str | None = Field(
        default=None, description="Optional override for Ollama base URL"
    )
    ollama_model: str | None = Field(
        default=None, description="Optional override for Ollama model identifier"
    )
    context_window: int | None = Field(
        default=None, description="Optional context window size override"
    )
    enable_thinking: bool = Field(
        default=False, description="Enable thinking / reasoning probe if supported"
    )
    reasoning_effort: ReasoningEffortType | None = Field(
        default=None, description="Optional reasoning effort override"
    )
    thinking_budget: int | None = Field(
        default=None, description="Optional thinking budget override"
    )
    task: AITaskType | None = Field(
        default=None, description="Optional AI task identifier to update test status for"
    )


class CloudTestRequest(BaseModel):
    """Request payload to test cloud provider connectivity."""

    provider: ApiProviderType = Field(
        ..., description="Cloud provider to test ('gemini', 'openai', or 'openrouter')"
    )
    model: str | None = Field(default=None, description="Optional model identifier override")
    context_window: int | None = Field(
        default=None, description="Optional context window size override"
    )
    enable_thinking: bool = Field(
        default=False, description="Enable thinking / reasoning probe if supported"
    )
    reasoning_effort: ReasoningEffortType | None = Field(
        default=None, description="Optional reasoning effort override"
    )
    thinking_budget: int | None = Field(
        default=None, description="Optional thinking budget override"
    )
    task: AITaskType | None = Field(
        default=None, description="Optional AI task identifier to update test status for"
    )


class SettingsConnectionTestResponse(BaseModel):
    """Response payload summarizing connectivity test results."""

    success: bool = Field(..., description="Whether connection and probe test succeeded")
    message: str = Field(..., description="Status or error message")
    available_models: list[str] | None = Field(
        default=None, description="List of models detected on the remote or local instance"
    )
    latency_ms: float | None = Field(
        default=None, description="Round-trip response latency in milliseconds"
    )


class AIModelTestResponse(SettingsConnectionTestResponse):
    """Response payload for testing an AI model, optionally including persisted model state."""

    model: AIModelRead | None = Field(
        default=None,
        description="Zaktualizowany rekord modelu (przy teście zapisanego modelu)",
    )


class OllamaModelItem(BaseModel):
    """Information about an installed Ollama model."""

    name: str = Field(description="Identyfikator i tag modelu np. qwen2.5:14b")
    size_bytes: int | None = Field(default=None, description="Rozmiar pliku modelu w bajtach")
    parameter_size: str | None = Field(default=None, description="Liczba parametrów np. 14B")
    quantization_level: str | None = Field(
        default=None, description="Poziom kwantyzacji np. Q4_K_M"
    )
    modified_at: datetime | None = Field(default=None, description="Data ostatniej modyfikacji")


class OllamaModelsResponse(BaseModel):
    """Response payload containing list of discovered Ollama models."""

    success: bool = Field(description="Czy udało się połączyć z serwerem Ollama")
    models: list[OllamaModelItem] = Field(
        default_factory=list, description="Lista wykrytych zainstalowanych modeli"
    )
    message: str = Field(description="Komunikat statusu lub opis błędu połączenia")
