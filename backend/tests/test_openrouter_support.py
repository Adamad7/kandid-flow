"""Tests for OpenRouter cloud provider support across registry, probes, and LLMClient."""

from __future__ import annotations

import copy
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import delete, select
from sqlalchemy.orm.attributes import flag_modified

from app.config import settings
from app.models.ai_model import AIModel
from app.models.settings import AppSettings
from app.services.llm_client import LLMClient
from tests.conftest import test_session_factory


def _make_litellm_response(content: str | None, reasoning_content: str | None = None):
    msg = SimpleNamespace(content=content, reasoning_content=reasoning_content)
    choice = SimpleNamespace(message=msg)
    return SimpleNamespace(choices=[choice], usage=None)


@pytest_asyncio.fixture(autouse=True)
async def preserve_registry_and_settings():
    """Snapshot and restore ai_models and app_settings around each test."""
    async with test_session_factory() as db:
        models = (await db.execute(select(AIModel))).scalars().all()
        model_snapshots = [
            {
                "id": m.id,
                "name": m.name,
                "kind": m.kind,
                "provider": m.provider,
                "model_id": m.model_id,
                "base_url": m.base_url,
                "context_window": m.context_window,
                "enable_thinking": m.enable_thinking,
                "reasoning_effort": m.reasoning_effort,
                "thinking_budget": m.thinking_budget,
                "is_verified": m.is_verified,
                "verification_message": m.verification_message,
                "verified_at": m.verified_at,
                "created_at": m.created_at,
                "updated_at": m.updated_at,
            }
            for m in models
        ]
        app_cfg = await db.get(AppSettings, 1)
        settings_snapshot = (
            {
                "auto_parse_mode": app_cfg.auto_parse_mode,
                "ollama_base_url": app_cfg.ollama_base_url,
                "ollama_model": app_cfg.ollama_model,
                "api_provider": app_cfg.api_provider,
                "api_model": app_cfg.api_model,
                "tasks_config": copy.deepcopy(app_cfg.tasks_config or {}),
            }
            if app_cfg is not None
            else None
        )

    try:
        yield
    finally:
        async with test_session_factory() as db:
            await db.execute(delete(AIModel))
            for row in model_snapshots:
                db.add(AIModel(**row))

            app_cfg = await db.get(AppSettings, 1)
            if settings_snapshot is not None:
                if app_cfg is None:
                    app_cfg = AppSettings(id=1, **settings_snapshot)
                    db.add(app_cfg)
                else:
                    for key, value in settings_snapshot.items():
                        setattr(app_cfg, key, value)
                    flag_modified(app_cfg, "tasks_config")
            await db.commit()


@pytest.mark.asyncio
async def test_settings_reports_has_openrouter_api_key(async_client: httpx.AsyncClient):
    """GET /api/v1/settings accurately reflects OPENROUTER_API_KEY configuration."""
    with patch.object(settings, "OPENROUTER_API_KEY", "sk-or-v1-valid-test-key-123456"):
        resp = await async_client.get("/api/v1/settings")
        assert resp.status_code == 200
        assert resp.json()["has_openrouter_api_key"] is True

    with patch.object(settings, "OPENROUTER_API_KEY", "your_openrouter_api_key_here"):
        resp = await async_client.get("/api/v1/settings")
        assert resp.status_code == 200
        assert resp.json()["has_openrouter_api_key"] is False


@pytest.mark.asyncio
async def test_openrouter_model_crud_and_probe(async_client: httpx.AsyncClient):
    """Create, update, and probe an OpenRouter model in the central AI model registry."""
    create_resp = await async_client.post(
        "/api/v1/settings/models",
        json={
            "name": "DeepSeek V4.1 Flash",
            "kind": "cloud",
            "provider": "openrouter",
            "model_id": "deepseek/deepseek-v4.1-flash-1214",
            "context_window": 128000,
            "enable_thinking": True,
            "reasoning_effort": "high",
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    model_id = created["id"]
    assert created["provider"] == "openrouter"
    assert created["model_id"] == "deepseek/deepseek-v4.1-flash-1214"
    assert created["is_verified"] is False

    # Update model metadata while keeping provider as openrouter
    update_resp = await async_client.put(
        f"/api/v1/settings/models/{model_id}",
        json={"name": "DeepSeek Flash 1214 (OR)", "reasoning_effort": "medium"},
    )
    assert update_resp.status_code == 200
    assert update_resp.json()["name"] == "DeepSeek Flash 1214 (OR)"
    assert update_resp.json()["provider"] == "openrouter"

    # Probe saved model via mocked litellm.acompletion
    mock_acompletion = AsyncMock(return_value=_make_litellm_response("ok"))
    with (
        patch.object(settings, "OPENROUTER_API_KEY", "sk-or-v1-valid-probe-key-987654"),
        patch("litellm.acompletion", mock_acompletion),
    ):
        test_resp = await async_client.post(f"/api/v1/settings/models/{model_id}/test")

    assert test_resp.status_code == 200
    data = test_resp.json()
    assert data["success"] is True
    assert data["model"]["is_verified"] is True
    call_kwargs = mock_acompletion.await_args.kwargs
    assert call_kwargs["model"] == "openrouter/deepseek/deepseek-v4.1-flash-1214"
    assert call_kwargs["api_key"] == "sk-or-v1-valid-probe-key-987654"
    assert call_kwargs["extra_headers"] == {"X-Title": "KandidFlow"}
    assert call_kwargs["reasoning_effort"] == "medium"
    assert call_kwargs["max_tokens"] == 512


@pytest.mark.asyncio
async def test_openrouter_probe_missing_key(async_client: httpx.AsyncClient):
    """OpenRouter probe returns clear error when OPENROUTER_API_KEY is missing."""
    with patch.object(settings, "OPENROUTER_API_KEY", None):
        resp = await async_client.post(
            "/api/v1/settings/models/test",
            json={
                "kind": "cloud",
                "provider": "openrouter",
                "model_id": "deepseek/deepseek-v4.1-flash-1214",
            },
        )
    assert resp.status_code == 200
    body = resp.json()
    assert body["success"] is False
    assert "OPENROUTER_API_KEY" in body["message"]


@pytest.mark.asyncio
async def test_llm_client_execute_spec_openrouter_prefix_and_headers():
    """_execute_spec avoids double openrouter/ prefix and passes headers + reasoning_effort."""
    client = LLMClient()
    client.openrouter_api_key = "sk-or-v1-unit-test-key-111222"

    mock_acompletion = AsyncMock(return_value=_make_litellm_response('{"status": "ok"}'))
    spec = {
        "id": "00000000-0000-0000-0000-000000000001",
        "name": "DeepSeek OR",
        "kind": "cloud",
        "provider": "openrouter",
        "model_id": "openrouter/deepseek/deepseek-v4.1-flash-1214",
        "base_url": "",
        "context_window": 128000,
        "enable_thinking": True,
        "reasoning_effort": "high",
        "thinking_budget": None,
    }

    with patch("litellm.acompletion", mock_acompletion):
        result = await client._execute_spec(
            spec=spec,
            system_prompt="Return JSON.",
            user_prompt="Say ok.",
            enable_thinking=None,
            timeout=None,
            custom_key=None,
            context_window=None,
            max_tokens=None,
            task="job_parsing",
            response_schema=None,
            temperature=0.2,
        )

    assert result == {"status": "ok"}
    kwargs = mock_acompletion.await_args.kwargs
    assert kwargs["model"] == "openrouter/deepseek/deepseek-v4.1-flash-1214"
    assert not kwargs["model"].startswith("openrouter/openrouter/")
    assert kwargs["api_key"] == "sk-or-v1-unit-test-key-111222"
    assert kwargs["extra_headers"] == {"X-Title": "KandidFlow"}
    assert kwargs["reasoning_effort"] == "high"


@pytest.mark.asyncio
async def test_llm_client_openrouter_format_fallback():
    """OpenRouter falls back json_schema -> json_object -> no response_format."""
    client = LLMClient()

    mock_acompletion = AsyncMock(
        side_effect=[
            RuntimeError("response_format json_schema is not supported"),
            RuntimeError("response_format json_object is not supported"),
            _make_litellm_response('```json\n{"parsed": true}\n```'),
        ]
    )

    with patch("litellm.acompletion", mock_acompletion):
        result = await client._call_litellm_json(
            litellm_model="openrouter/deepseek/deepseek-v4.1-flash-1214",
            api_key="sk-or-v1-unit-test-key-333444",
            system_prompt="Return JSON.",
            user_prompt="Test fallback.",
            max_tokens=1024,
            timeout=30.0,
            temperature=0.1,
            response_schema={"type": "object", "properties": {"parsed": {"type": "boolean"}}},
            extra_kwargs={"extra_headers": {"X-Title": "KandidFlow"}},
        )

    assert result == {"parsed": True}
    assert mock_acompletion.await_count == 3
    first_fmt = mock_acompletion.await_args_list[0].kwargs.get("response_format")
    second_fmt = mock_acompletion.await_args_list[1].kwargs.get("response_format")
    third_call_kwargs = mock_acompletion.await_args_list[2].kwargs
    assert first_fmt["type"] == "json_schema"
    assert second_fmt["type"] == "json_object"
    assert "response_format" not in third_call_kwargs


@pytest.mark.asyncio
async def test_llm_client_generate_json_sk_or_key_autodetect():
    """Custom sk-or- API key with provider='api' routes to OpenRouter before OpenAI."""
    client = LLMClient()
    mock_acompletion = AsyncMock(return_value=_make_litellm_response('{"routed": "openrouter"}'))

    with (
        patch.dict("os.environ", {}, clear=False),
        patch.object(settings, "TEST_AI_PROVIDER", "mock"),
        patch.object(
            client,
            "_resolve_runtime_config",
            AsyncMock(
                return_value={
                    "auto_parse_mode": "auto_api_only",
                    "ollama_base_url": "",
                    "ollama_model": "",
                    "api_provider": "openai",
                    "api_model": "deepseek/deepseek-v4.1-flash-1214",
                    "routing_mode": "cloud",
                    "local_context_window": 32768,
                    "local_enable_thinking": False,
                    "local_reasoning_effort": "medium",
                    "local_thinking_budget": None,
                    "cloud_context_window": 32768,
                    "cloud_enable_thinking": False,
                    "cloud_reasoning_effort": "medium",
                    "cloud_thinking_budget": None,
                    "model_chain": [],
                }
            ),
        ),
        patch("litellm.acompletion", mock_acompletion),
    ):
        result = await client.generate_json(
            system_prompt="Return JSON.",
            user_prompt="Hello.",
            provider="api",
            model="deepseek/deepseek-v4.1-flash-1214",
            api_key="sk-or-v1-custom-user-key-555666",
        )

    assert result == {"routed": "openrouter"}
    kwargs = mock_acompletion.await_args.kwargs
    assert kwargs["model"] == "openrouter/deepseek/deepseek-v4.1-flash-1214"
    assert kwargs["api_key"] == "sk-or-v1-custom-user-key-555666"
