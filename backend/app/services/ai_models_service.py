"""Service layer for AI Model registry management, connectivity probing, and task defaults."""

from __future__ import annotations

import logging
import re
import time
from typing import Any
from uuid import UUID

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.ai_model import AIModel
from app.models.settings import AppSettings
from app.schemas.settings import (
    AIModelTestRequest,
    AITasksConfig,
    SettingsConnectionTestResponse,
    create_default_tasks_config,
)

logger = logging.getLogger(__name__)

ALL_AI_TASKS = (
    "job_parsing",
    "job_matching",
    "cv_generation",
    "cv_refinement",
    "knowledge_base_parsing",
)


def is_valid_api_key(key: str | None) -> bool:
    """Validate whether an API key is non-empty, > 10 chars, and not a placeholder."""
    return bool(key and not key.startswith("your_") and len(key.strip()) > 10)


async def get_or_create_app_settings(db: AsyncSession) -> AppSettings:
    """Fetch singleton AppSettings row (id=1), creating defaults if missing."""
    stmt = select(AppSettings).where(AppSettings.id == 1)
    result = await db.execute(stmt)
    app_setting = result.scalar_one_or_none()
    if app_setting is not None:
        return app_setting

    default_tasks = create_default_tasks_config(
        ollama_model=settings.INITIAL_OLLAMA_MODEL,
        api_provider=settings.INITIAL_API_PROVIDER,  # type: ignore[arg-type]
        api_model=settings.INITIAL_API_MODEL,
    ).model_dump(mode="json")
    app_setting = AppSettings(
        id=1,
        auto_parse_mode=settings.INITIAL_AUTO_PARSE_MODE,
        ollama_base_url=settings.INITIAL_OLLAMA_BASE_URL,
        ollama_model=settings.INITIAL_OLLAMA_MODEL,
        api_provider=settings.INITIAL_API_PROVIDER,
        api_model=settings.INITIAL_API_MODEL,
        tasks_config=default_tasks,
    )
    db.add(app_setting)
    await db.flush()
    return app_setting


async def list_registered_models(db: AsyncSession) -> list[AIModel]:
    """Return all registered AI models ordered by creation timestamp."""
    stmt = select(AIModel).order_by(AIModel.created_at.asc(), AIModel.name.asc())
    res = await db.execute(stmt)
    return list(res.scalars().all())


async def sync_single_model_default(db: AsyncSession, app_setting: AppSettings) -> bool:
    """Assign the sole registered model as primary for all 4 AI tasks when count == 1."""
    models = await list_registered_models(db)
    if len(models) != 1:
        return False

    sole_model = models[0]
    tasks_obj = AITasksConfig.model_validate(app_setting.tasks_config or {})
    for task_key in ALL_AI_TASKS:
        task_cfg = getattr(tasks_obj, task_key)
        task_cfg.primary_model_id = sole_model.id
        task_cfg.fallback_model_id = None

    app_setting.tasks_config = tasks_obj.model_dump(mode="json")
    return True


async def cleanup_deleted_model_references(
    db: AsyncSession,
    app_setting: AppSettings,
    deleted_id: UUID,
) -> None:
    """Remove deleted model ID from all tasks and apply single-model default if 1 remains."""
    tasks_obj = AITasksConfig.model_validate(app_setting.tasks_config or {})
    for task_key in ALL_AI_TASKS:
        task_cfg = getattr(tasks_obj, task_key)
        if task_cfg.primary_model_id == deleted_id:
            task_cfg.primary_model_id = None
        if task_cfg.fallback_model_id == deleted_id:
            task_cfg.fallback_model_id = None

    app_setting.tasks_config = tasks_obj.model_dump(mode="json")
    await sync_single_model_default(db, app_setting)


def build_duplicate_name(original_name: str, existing_names: set[str]) -> str:
    """Generate a unique duplicate display name capped strictly at 100 characters."""
    clean_orig = (original_name or "Model").strip() or "Model"
    suffix = " (kopia)"
    base = clean_orig[: 100 - len(suffix)].rstrip()
    candidate = f"{base}{suffix}"
    if candidate not in existing_names:
        return candidate

    index = 2
    while True:
        numbered_suffix = f" (kopia {index})"
        base = clean_orig[: 100 - len(numbered_suffix)].rstrip()
        candidate = f"{base}{numbered_suffix}"
        if candidate not in existing_names:
            return candidate
        index += 1


async def test_ollama_model_probe(
    *,
    base_url: str,
    target_model: str,
) -> SettingsConnectionTestResponse:
    """Connect to Ollama /api/tags, measure latency, and verify target model availability."""
    clean_url = base_url.strip().rstrip("/")
    clean_model = target_model.strip()

    if not clean_url:
        return SettingsConnectionTestResponse(
            success=False,
            message="Brak skonfigurowanego adresu URL dla Ollama.",
        )

    start_time = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{clean_url}/api/tags")
        latency_ms = round((time.perf_counter() - start_time) * 1000, 2)

        if resp.status_code != 200:
            return SettingsConnectionTestResponse(
                success=False,
                latency_ms=latency_ms,
                message=f"Serwer Ollama zwrócił kod HTTP {resp.status_code}: {resp.text[:200]}",
            )

        data = resp.json()
        raw_models = data.get("models", [])
        available_models = [
            m.get("name")
            for m in raw_models
            if isinstance(m, dict) and "name" in m and isinstance(m["name"], str)
        ]

        if clean_model:
            model_exists = any(
                m == clean_model
                or m.startswith(f"{clean_model}:")
                or clean_model.startswith(f"{m}:")
                for m in available_models
            )
            if not model_exists:
                models_str = (
                    ", ".join(available_models)
                    if available_models
                    else "brak zainstalowanych modeli"
                )
                return SettingsConnectionTestResponse(
                    success=False,
                    latency_ms=latency_ms,
                    available_models=available_models,
                    message=(
                        f"Połączono z Ollama, ale model '{clean_model}' nie został znaleziony. "
                        f"Dostępne modele: {models_str}."
                    ),
                )
            return SettingsConnectionTestResponse(
                success=True,
                latency_ms=latency_ms,
                available_models=available_models,
                message=(
                    f"Pomyślnie połączono z Ollama ({clean_url}). "
                    f"Model '{clean_model}' jest gotowy do użycia."
                ),
            )

        return SettingsConnectionTestResponse(
            success=True,
            latency_ms=latency_ms,
            available_models=available_models,
            message=f"Pomyślnie połączono z Ollama ({clean_url}).",
        )
    except httpx.TimeoutException:
        latency_ms = round((time.perf_counter() - start_time) * 1000, 2)
        return SettingsConnectionTestResponse(
            success=False,
            latency_ms=latency_ms,
            message=(
                f"Przekroczono limit czasu połączenia (5.0s) z instancją "
                f"Ollama pod adresem {clean_url}."
            ),
        )
    except httpx.ConnectError:
        return SettingsConnectionTestResponse(
            success=False,
            message=(
                f"Nie udało się połączyć z serwerem Ollama pod adresem {clean_url}. "
                "Upewnij się, że usługa Ollama działa."
            ),
        )
    except Exception as exc:
        return SettingsConnectionTestResponse(
            success=False,
            message=f"Błąd podczas testu połączenia z Ollama: {exc}",
        )


async def test_cloud_model_probe(
    *,
    provider: str,
    model_id: str,
    enable_thinking: bool = False,
    reasoning_effort: str | None = None,
) -> SettingsConnectionTestResponse:
    """Validate cloud API credentials and execute minimal completion probe via litellm."""
    clean_model = model_id.strip()

    if provider == "gemini":
        key = settings.GEMINI_API_KEY
        if not is_valid_api_key(key):
            return SettingsConnectionTestResponse(
                success=False,
                message="Brak skonfigurowanego lub niepoprawny klucz GEMINI_API_KEY w pliku .env.",
            )
        litellm_model = (
            clean_model if clean_model.startswith("gemini/") else f"gemini/{clean_model}"
        )
    elif provider == "openai":
        key = settings.OPENAI_API_KEY
        if not is_valid_api_key(key):
            return SettingsConnectionTestResponse(
                success=False,
                message="Brak skonfigurowanego lub niepoprawny klucz OPENAI_API_KEY w pliku .env.",
            )
        litellm_model = clean_model
    elif provider == "openrouter":
        key = settings.OPENROUTER_API_KEY
        if not is_valid_api_key(key):
            return SettingsConnectionTestResponse(
                success=False,
                message=(
                    "Brak skonfigurowanego lub niepoprawny klucz OPENROUTER_API_KEY w pliku .env."
                ),
            )
        litellm_model = (
            clean_model if clean_model.startswith("openrouter/") else f"openrouter/{clean_model}"
        )
    else:
        return SettingsConnectionTestResponse(
            success=False,
            message=f"Nieobsługiwany dostawca chmury: {provider}",
        )

    start_time = time.perf_counter()
    try:
        import litellm

        litellm.drop_params = True
        extra_kwargs: dict[str, Any] = {}
        if provider == "openrouter":
            extra_kwargs["extra_headers"] = {"X-Title": "KandidFlow"}
        if enable_thinking:
            extra_kwargs["reasoning_effort"] = reasoning_effort or "medium"

        is_gemini_reasoning = provider == "gemini" and bool(
            re.search(r"gemini-(?:2\.5|[3-9])", litellm_model.lower())
        )
        probe_max_tokens = 512 if (is_gemini_reasoning or enable_thinking) else 16
        probe_timeout = 15.0 if is_gemini_reasoning or enable_thinking else 12.0

        response = await litellm.acompletion(
            model=litellm_model,
            api_key=key,
            messages=[
                {"role": "system", "content": "Jesteś testerem połączenia KandidFlow."},
                {"role": "user", "content": "Odpowiedz 'ok'"},
            ],
            max_tokens=probe_max_tokens,
            timeout=probe_timeout,
            **extra_kwargs,
        )
        latency_ms = round((time.perf_counter() - start_time) * 1000, 2)
        message = response.choices[0].message
        reply = message.content or getattr(message, "reasoning_content", None) or ""
        return SettingsConnectionTestResponse(
            success=True,
            latency_ms=latency_ms,
            message=(
                f"Pomyślnie połączono z dostawcą {provider.upper()} ({clean_model}). "
                f"Odpowiedź: {reply.strip()}"
            ),
        )
    except Exception as exc:
        latency_ms = round((time.perf_counter() - start_time) * 1000, 2)
        return SettingsConnectionTestResponse(
            success=False,
            latency_ms=latency_ms,
            message=f"Błąd komunikacji z modelem chmurowym {provider} ({clean_model}): {exc}",
        )


async def test_ai_model_connection(
    payload: AIModelTestRequest,
    default_ollama_base_url: str,
) -> SettingsConnectionTestResponse:
    """Dispatch connectivity test for either a local Ollama or cloud model configuration."""
    if payload.kind == "local":
        target_url = (payload.base_url or default_ollama_base_url or "").strip()
        return await test_ollama_model_probe(
            base_url=target_url,
            target_model=payload.model_id,
        )

    return await test_cloud_model_probe(
        provider=payload.provider,
        model_id=payload.model_id,
        enable_thinking=payload.enable_thinking,
        reasoning_effort=payload.reasoning_effort,
    )
