"""Application runtime settings and AI model registry API endpoints."""

import logging
from datetime import UTC, datetime
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import TypeAdapter
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db_session
from app.models.ai_model import AIModel
from app.models.settings import AppSettings
from app.schemas.settings import (
    AIModelCreate,
    AIModelRead,
    AIModelTestRequest,
    AIModelTestResponse,
    AIModelUpdate,
    AITasksConfig,
    AppSettingsRead,
    AppSettingsUpdate,
    CloudTestRequest,
    OllamaModelItem,
    OllamaModelsResponse,
    OllamaTestRequest,
    SettingsConnectionTestResponse,
)
from app.services.ai_models_service import (
    ALL_AI_TASKS,
    build_duplicate_name,
    cleanup_deleted_model_references,
    get_or_create_app_settings,
    is_valid_api_key,
    list_registered_models,
    sync_single_model_default,
    test_ai_model_connection,
    test_cloud_model_probe,
    test_ollama_model_probe,
)
from app.services.cv_prompts import DEFAULT_CV_GENERATION_SYSTEM_PROMPT

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/settings", tags=["Settings"])


def _normalize_tasks_config(tasks_cfg: AITasksConfig) -> AITasksConfig:
    """Normalize task prompts (treat empty or identical-to-default cv_generation prompt as None)."""
    cv_prompt = tasks_cfg.cv_generation.system_prompt
    if cv_prompt is not None:
        stripped = cv_prompt.strip()
        if not stripped or stripped == DEFAULT_CV_GENERATION_SYSTEM_PROMPT.strip():
            tasks_cfg.cv_generation.system_prompt = None
        else:
            tasks_cfg.cv_generation.system_prompt = stripped
    return tasks_cfg


def _build_app_settings_read(
    app_setting: AppSettings,
    models: list[AIModel],
) -> AppSettingsRead:
    """Construct AppSettingsRead schema with registered models and API key flags."""
    tasks_cfg = (
        AITasksConfig.model_validate(app_setting.tasks_config)
        if app_setting.tasks_config
        else AITasksConfig()
    )
    return AppSettingsRead(
        id=app_setting.id,
        auto_parse_mode=app_setting.auto_parse_mode,
        ollama_base_url=app_setting.ollama_base_url,
        ollama_model=app_setting.ollama_model,
        api_provider=app_setting.api_provider,
        api_model=app_setting.api_model,
        tasks_config=tasks_cfg,
        updated_at=app_setting.updated_at,
        has_gemini_api_key=is_valid_api_key(settings.GEMINI_API_KEY),
        has_openai_api_key=is_valid_api_key(settings.OPENAI_API_KEY),
        has_openrouter_api_key=is_valid_api_key(settings.OPENROUTER_API_KEY),
        default_cv_generation_system_prompt=DEFAULT_CV_GENERATION_SYSTEM_PROMPT,
        models=[AIModelRead.model_validate(m) for m in models],
    )


async def _validate_task_model_ids(
    db: AsyncSession,
    tasks_cfg: AITasksConfig,
) -> None:
    """Ensure any primary_model_id or fallback_model_id references an existing AIModel."""
    referenced_ids: set[UUID] = set()
    for task_key in ALL_AI_TASKS:
        task_obj = getattr(tasks_cfg, task_key)
        if task_obj.primary_model_id is not None:
            referenced_ids.add(task_obj.primary_model_id)
        if task_obj.fallback_model_id is not None:
            referenced_ids.add(task_obj.fallback_model_id)

    if not referenced_ids:
        return

    stmt = select(AIModel.id).where(AIModel.id.in_(referenced_ids))
    res = await db.execute(stmt)
    existing_ids = set(res.scalars().all())
    missing = referenced_ids - existing_ids
    if missing:
        missing_str = ", ".join(str(m) for m in sorted(missing, key=str))
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Wybrany model AI nie istnieje w bazie modeli: {missing_str}",
        )


async def _update_task_test_status(
    db: AsyncSession,
    app_setting: AppSettings | None,
    task: str | None,
    is_local: bool,
    passed: bool,
    message: str,
) -> None:
    """Persist legacy connectivity test results into task_model configuration."""
    if not task or not app_setting:
        return
    try:
        tasks_obj = AITasksConfig.model_validate(app_setting.tasks_config or {})
        task_cfg = getattr(tasks_obj, task, None)
        if task_cfg is not None:
            if is_local:
                task_cfg.local_test_passed = passed
                task_cfg.local_test_message = message
            else:
                task_cfg.cloud_test_passed = passed
                task_cfg.cloud_test_message = message
            app_setting.tasks_config = tasks_obj.model_dump(mode="json")
            await db.commit()
    except Exception as exc:
        logger.warning(
            "Could not persist %s test status for task '%s': %s",
            "local" if is_local else "cloud",
            task,
            exc,
        )


@router.get(
    "",
    response_model=AppSettingsRead,
    summary="Get application runtime settings",
)
async def get_settings(
    db: AsyncSession = Depends(get_db_session),
) -> AppSettingsRead:
    """Fetch current runtime settings and registered AI models."""
    stmt = select(AppSettings).where(AppSettings.id == 1)
    result = await db.execute(stmt)
    app_setting = result.scalar_one_or_none()

    if not app_setting:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Application settings not found",
        )

    models = await list_registered_models(db)
    return _build_app_settings_read(app_setting, models)


@router.put(
    "",
    response_model=AppSettingsRead,
    summary="Update application runtime settings",
)
@router.patch(
    "",
    response_model=AppSettingsRead,
    summary="Partially update application runtime settings",
)
async def update_settings(
    update_data: AppSettingsUpdate,
    db: AsyncSession = Depends(get_db_session),
) -> AppSettingsRead:
    """Update runtime settings and per-task model assignments."""
    stmt = select(AppSettings).where(AppSettings.id == 1)
    result = await db.execute(stmt)
    app_setting = result.scalar_one_or_none()

    if update_data.tasks_config is not None:
        await _validate_task_model_ids(db, update_data.tasks_config)

    if not app_setting:
        tasks_dump = (
            _normalize_tasks_config(update_data.tasks_config).model_dump(mode="json")
            if update_data.tasks_config is not None
            else AITasksConfig().model_dump(mode="json")
        )
        app_setting = AppSettings(
            id=1,
            auto_parse_mode=update_data.auto_parse_mode or settings.INITIAL_AUTO_PARSE_MODE,
            ollama_base_url=update_data.ollama_base_url or settings.INITIAL_OLLAMA_BASE_URL,
            ollama_model=update_data.ollama_model or settings.INITIAL_OLLAMA_MODEL,
            api_provider=update_data.api_provider or settings.INITIAL_API_PROVIDER,
            api_model=update_data.api_model or settings.INITIAL_API_MODEL,
            tasks_config=tasks_dump,
        )
        db.add(app_setting)
    else:
        update_dict = update_data.model_dump(exclude_unset=True)
        if "tasks_config" in update_dict and update_data.tasks_config is not None:
            app_setting.tasks_config = _normalize_tasks_config(update_data.tasks_config).model_dump(
                mode="json"
            )
            update_dict.pop("tasks_config", None)
        for field, value in update_dict.items():
            setattr(app_setting, field, value)

    await db.commit()
    await db.refresh(app_setting)
    models = await list_registered_models(db)
    logger.info(
        "Updated application settings (mode=%s, models=%d)",
        app_setting.auto_parse_mode,
        len(models),
    )
    return _build_app_settings_read(app_setting, models)


# ---------------------------------------------------------------------------
# AI Model Registry CRUD & Testing Endpoints
# ---------------------------------------------------------------------------


@router.get(
    "/models",
    response_model=list[AIModelRead],
    summary="List all registered AI models",
)
async def list_ai_models(
    db: AsyncSession = Depends(get_db_session),
) -> list[AIModelRead]:
    """Return all registered local and cloud AI models."""
    models = await list_registered_models(db)
    return [AIModelRead.model_validate(m) for m in models]


@router.post(
    "/models",
    response_model=AIModelRead,
    status_code=status.HTTP_201_CREATED,
    summary="Add a new AI model to the database",
)
async def create_ai_model(
    payload: AIModelCreate,
    db: AsyncSession = Depends(get_db_session),
) -> AIModelRead:
    """Create a new AI model (verified or unverified) and apply single-model default if sole."""
    now_utc = datetime.now(UTC)
    model_row = AIModel(
        name=payload.name or payload.model_id[:100],
        kind=payload.kind,
        provider=payload.provider,
        model_id=payload.model_id,
        base_url=payload.base_url if payload.kind == "local" else None,
        context_window=payload.context_window,
        enable_thinking=payload.enable_thinking,
        reasoning_effort=payload.reasoning_effort,
        thinking_budget=payload.thinking_budget,
        is_verified=payload.is_verified,
        verification_message=payload.verification_message,
        verified_at=now_utc if payload.is_verified else None,
    )
    db.add(model_row)
    await db.flush()

    app_setting = await get_or_create_app_settings(db)
    await sync_single_model_default(db, app_setting)

    await db.commit()
    await db.refresh(model_row)
    return AIModelRead.model_validate(model_row)


@router.post(
    "/models/test",
    response_model=AIModelTestResponse,
    summary="Test communication with an AI model configuration before saving",
)
async def test_unsaved_ai_model(
    payload: AIModelTestRequest,
    db: AsyncSession = Depends(get_db_session),
) -> AIModelTestResponse:
    """Probe an AI model configuration without modifying persisted model rows."""
    stmt = select(AppSettings).where(AppSettings.id == 1)
    res = await db.execute(stmt)
    app_setting = res.scalar_one_or_none()
    default_ollama_url = (
        app_setting.ollama_base_url if app_setting and app_setting.ollama_base_url else ""
    ) or settings.INITIAL_OLLAMA_BASE_URL

    probe = await test_ai_model_connection(payload, default_ollama_url)
    return AIModelTestResponse(
        success=probe.success,
        message=probe.message,
        available_models=probe.available_models,
        latency_ms=probe.latency_ms,
        model=None,
    )


@router.put(
    "/models/{model_id}",
    response_model=AIModelRead,
    summary="Update an existing AI model in the database",
)
async def update_ai_model(
    model_id: UUID,
    payload: AIModelUpdate,
    db: AsyncSession = Depends(get_db_session),
) -> AIModelRead:
    """Edit model settings or custom name; reset verification if connection parameters change."""
    stmt = select(AIModel).where(AIModel.id == model_id)
    res = await db.execute(stmt)
    model_row = res.scalar_one_or_none()
    if not model_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Nie znaleziono modelu AI o podanym identyfikatorze.",
        )

    update_dict = payload.model_dump(exclude_unset=True)

    new_kind = update_dict.get("kind", model_row.kind)
    new_provider = update_dict.get("provider", model_row.provider)
    new_context = update_dict.get("context_window", model_row.context_window)
    if new_kind == "local" and new_provider != "ollama":
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Model lokalny musi używać dostawcy 'ollama'.",
        )
    if new_kind == "cloud" and new_provider not in ("gemini", "openai", "openrouter"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Model chmurowy musi używać dostawcy 'gemini', 'openai' lub 'openrouter'.",
        )
    if new_kind == "local" and new_context > 131072:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Maksymalne okno kontekstu dla modelu lokalnego to 131072 tokenów.",
        )

    new_model_id_val = update_dict.get("model_id", model_row.model_id)
    new_base_url = update_dict.get("base_url", model_row.base_url) if new_kind == "local" else None

    connection_changed = (
        new_kind != model_row.kind
        or new_provider != model_row.provider
        or new_model_id_val != model_row.model_id
        or new_base_url != model_row.base_url
    )

    if "name" in update_dict and not update_dict["name"]:
        update_dict["name"] = new_model_id_val[:100]

    for field, value in update_dict.items():
        if field in ("is_verified", "verification_message"):
            continue
        setattr(model_row, field, value)

    if new_kind != "local":
        model_row.base_url = None

    if "is_verified" in update_dict and update_dict["is_verified"] is not None:
        model_row.is_verified = bool(update_dict["is_verified"])
        if "verification_message" in update_dict:
            model_row.verification_message = update_dict["verification_message"]
        model_row.verified_at = datetime.now(UTC) if model_row.is_verified else None
    elif connection_changed:
        model_row.is_verified = False
        model_row.verification_message = None
        model_row.verified_at = None

    await db.commit()
    await db.refresh(model_row)
    return AIModelRead.model_validate(model_row)


@router.post(
    "/models/{model_id}/duplicate",
    response_model=AIModelRead,
    status_code=status.HTTP_201_CREATED,
    summary="Duplicate an existing AI model entry",
)
async def duplicate_ai_model(
    model_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> AIModelRead:
    """Create a copy of an existing AI model preserving its configuration and status."""
    stmt = select(AIModel).where(AIModel.id == model_id)
    res = await db.execute(stmt)
    source = res.scalar_one_or_none()
    if not source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Nie znaleziono modelu AI do skopiowania.",
        )

    existing_models = await list_registered_models(db)
    existing_names = {m.name for m in existing_models}
    copy_name = build_duplicate_name(source.name, existing_names)

    cloned = AIModel(
        name=copy_name,
        kind=source.kind,
        provider=source.provider,
        model_id=source.model_id,
        base_url=source.base_url,
        context_window=source.context_window,
        enable_thinking=source.enable_thinking,
        reasoning_effort=source.reasoning_effort,
        thinking_budget=source.thinking_budget,
        is_verified=source.is_verified,
        verification_message=source.verification_message,
        verified_at=source.verified_at,
    )
    db.add(cloned)
    await db.commit()
    await db.refresh(cloned)
    return AIModelRead.model_validate(cloned)


@router.delete(
    "/models/{model_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an AI model from the database",
)
async def delete_ai_model(
    model_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> Response:
    """Delete a model, clear references in task assignments, and auto-assign if 1 remains."""
    stmt = select(AIModel).where(AIModel.id == model_id)
    res = await db.execute(stmt)
    model_row = res.scalar_one_or_none()
    if not model_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Nie znaleziono modelu AI do usunięcia.",
        )

    await db.delete(model_row)
    await db.flush()

    app_setting = await get_or_create_app_settings(db)
    await cleanup_deleted_model_references(db, app_setting, model_id)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/models/{model_id}/test",
    response_model=AIModelTestResponse,
    summary="Test communication for a saved AI model and update its verification status",
)
async def test_saved_ai_model(
    model_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> AIModelTestResponse:
    """Run connectivity test for a persisted AI model and update its verification status."""
    stmt = select(AIModel).where(AIModel.id == model_id)
    res = await db.execute(stmt)
    model_row = res.scalar_one_or_none()
    if not model_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Nie znaleziono modelu AI o podanym identyfikatorze.",
        )

    settings_stmt = select(AppSettings).where(AppSettings.id == 1)
    settings_res = await db.execute(settings_stmt)
    app_setting = settings_res.scalar_one_or_none()
    default_ollama_url = (
        app_setting.ollama_base_url if app_setting and app_setting.ollama_base_url else ""
    ) or settings.INITIAL_OLLAMA_BASE_URL

    probe_req = AIModelTestRequest(
        kind=model_row.kind,  # type: ignore[arg-type]
        provider=model_row.provider,  # type: ignore[arg-type]
        model_id=model_row.model_id,
        base_url=model_row.base_url,
        context_window=model_row.context_window,
        enable_thinking=model_row.enable_thinking,
        reasoning_effort=model_row.reasoning_effort,  # type: ignore[arg-type]
        thinking_budget=model_row.thinking_budget,
    )
    probe = await test_ai_model_connection(probe_req, default_ollama_url)

    model_row.is_verified = probe.success
    model_row.verification_message = probe.message
    model_row.verified_at = datetime.now(UTC) if probe.success else None
    await db.commit()
    await db.refresh(model_row)

    return AIModelTestResponse(
        success=probe.success,
        message=probe.message,
        available_models=probe.available_models,
        latency_ms=probe.latency_ms,
        model=AIModelRead.model_validate(model_row),
    )


# ---------------------------------------------------------------------------
# Ollama Discovery & Legacy Test Endpoints
# ---------------------------------------------------------------------------


@router.get(
    "/ollama/models",
    response_model=OllamaModelsResponse,
    summary="List installed models on Ollama instance",
)
async def list_ollama_models(
    base_url: str | None = None,
    db: AsyncSession = Depends(get_db_session),
) -> OllamaModelsResponse:
    """Query Ollama /api/tags and return discovered installed models with details."""
    target_url = (base_url or "").strip().rstrip("/")
    if not target_url:
        stmt = select(AppSettings).where(AppSettings.id == 1)
        result = await db.execute(stmt)
        app_setting = result.scalar_one_or_none()
        if app_setting and app_setting.ollama_base_url:
            target_url = app_setting.ollama_base_url.strip().rstrip("/")

    if not target_url:
        return OllamaModelsResponse(
            success=False,
            models=[],
            message="Brak skonfigurowanego adresu URL dla Ollama.",
        )

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{target_url}/api/tags")

        if resp.status_code != 200:
            return OllamaModelsResponse(
                success=False,
                models=[],
                message=f"Serwer Ollama zwrócił kod HTTP {resp.status_code}: {resp.text[:200]}",
            )

        data = resp.json()
        raw_models = data.get("models", [])
        parsed_models: list[OllamaModelItem] = []

        if isinstance(raw_models, list):
            for item in raw_models:
                if not isinstance(item, dict):
                    continue
                name = item.get("name")
                if not name or not isinstance(name, str):
                    continue

                size = item.get("size")
                size_bytes = size if isinstance(size, int) else None

                details = item.get("details")
                parameter_size = None
                quantization_level = None
                if isinstance(details, dict):
                    p_size = details.get("parameter_size")
                    if isinstance(p_size, str):
                        parameter_size = p_size
                    q_level = details.get("quantization_level")
                    if isinstance(q_level, str):
                        quantization_level = q_level

                mod_at: datetime | None = None
                raw_mod = item.get("modified_at")
                if raw_mod:
                    try:
                        mod_at = TypeAdapter(datetime).validate_python(raw_mod)
                    except Exception:
                        mod_at = None

                parsed_models.append(
                    OllamaModelItem(
                        name=name,
                        size_bytes=size_bytes,
                        parameter_size=parameter_size,
                        quantization_level=quantization_level,
                        modified_at=mod_at,
                    )
                )

        return OllamaModelsResponse(
            success=True,
            models=parsed_models,
            message=f"Pomyślnie wykryto {len(parsed_models)} modeli w Ollama.",
        )
    except httpx.TimeoutException:
        return OllamaModelsResponse(
            success=False,
            models=[],
            message=(
                f"Przekroczono limit czasu połączenia (5.0s) z instancją "
                f"Ollama pod adresem {target_url}."
            ),
        )
    except httpx.ConnectError:
        return OllamaModelsResponse(
            success=False,
            models=[],
            message=(
                f"Nie udało się połączyć z serwerem Ollama pod adresem {target_url}. "
                "Upewnij się, że usługa Ollama działa."
            ),
        )
    except Exception as exc:
        return OllamaModelsResponse(
            success=False,
            models=[],
            message=f"Błąd podczas pobierania modeli z Ollama: {exc}",
        )


@router.post(
    "/test-ollama",
    response_model=SettingsConnectionTestResponse,
    summary="Test connection to local Ollama instance and verify model availability",
)
async def test_ollama_connection(
    payload: OllamaTestRequest,
    db: AsyncSession = Depends(get_db_session),
) -> SettingsConnectionTestResponse:
    """Connect to Ollama /api/tags, measure latency, and verify target model."""
    stmt = select(AppSettings).where(AppSettings.id == 1)
    result = await db.execute(stmt)
    app_setting = result.scalar_one_or_none()

    base_url = (
        (payload.ollama_base_url or (app_setting.ollama_base_url if app_setting else None) or "")
        .strip()
        .rstrip("/")
    )
    target_model = (
        payload.ollama_model or (app_setting.ollama_model if app_setting else None) or ""
    ).strip()

    res = await test_ollama_model_probe(base_url=base_url, target_model=target_model)
    await _update_task_test_status(
        db, app_setting, payload.task, is_local=True, passed=res.success, message=res.message
    )
    return res


@router.post(
    "/test-cloud",
    response_model=SettingsConnectionTestResponse,
    summary="Test connection to Cloud LLM provider (Gemini, OpenAI, or OpenRouter)",
)
async def test_cloud_connection(
    payload: CloudTestRequest,
    db: AsyncSession = Depends(get_db_session),
) -> SettingsConnectionTestResponse:
    """Validate cloud API credentials and execute probe completion via litellm."""
    stmt = select(AppSettings).where(AppSettings.id == 1)
    result = await db.execute(stmt)
    app_setting = result.scalar_one_or_none()

    provider = payload.provider
    db_model = (
        app_setting.api_model if (app_setting and app_setting.api_provider == provider) else None
    )
    model = (payload.model or db_model or "").strip()

    if not model:
        if provider == "gemini":
            model = "gemini-3.8-flash"
        elif provider == "openai":
            model = "gpt-4o-mini"
        elif provider == "openrouter":
            model = "deepseek/deepseek-v4.1-flash-1214"

    res = await test_cloud_model_probe(
        provider=provider,
        model_id=model,
        enable_thinking=payload.enable_thinking,
        reasoning_effort=payload.reasoning_effort,
    )
    await _update_task_test_status(
        db,
        app_setting,
        payload.task,
        is_local=False,
        passed=res.success,
        message=res.message,
    )
    return res
