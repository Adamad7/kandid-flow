"""Tests for the central AI Models Registry, task assignment rules, probes, and LLM routing."""

from __future__ import annotations

import copy
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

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


async def _clear_registry() -> None:
    """Remove all registered AI models and clear primary/fallback IDs in tasks_config."""
    async with test_session_factory() as db:
        await db.execute(delete(AIModel))
        app_cfg = await db.get(AppSettings, 1)
        if app_cfg is not None and isinstance(app_cfg.tasks_config, dict):
            updated_tasks = copy.deepcopy(app_cfg.tasks_config)
            for task_key in (
                "job_parsing",
                "knowledge_base_parsing",
                "cv_generation",
                "cv_refinement",
            ):
                if isinstance(updated_tasks.get(task_key), dict):
                    updated_tasks[task_key]["primary_model_id"] = None
                    updated_tasks[task_key]["fallback_model_id"] = None
            app_cfg.tasks_config = updated_tasks
            flag_modified(app_cfg, "tasks_config")
        await db.commit()


@pytest.mark.asyncio
async def test_create_models_defaults_and_name_validation(async_client: httpx.AsyncClient):
    """Verify default name, <=100 char limit, >100 rejection, and verification status."""
    await _clear_registry()

    # 1. Default name from model_id, added unverified
    res_local = await async_client.post(
        "/api/v1/settings/models",
        json={
            "kind": "local",
            "provider": "ollama",
            "model_id": "qwen2.5:14b",
            "context_window": 16384,
            "is_verified": False,
        },
    )
    assert res_local.status_code == 201
    local_data = res_local.json()
    assert local_data["name"] == "qwen2.5:14b"
    assert local_data["is_verified"] is False
    assert local_data["verified_at"] is None

    # 2. Custom 100-char name, added verified
    name_100 = "M" * 100
    res_cloud = await async_client.post(
        "/api/v1/settings/models",
        json={
            "name": name_100,
            "kind": "cloud",
            "provider": "gemini",
            "model_id": "gemini-2.5-flash",
            "context_window": 32768,
            "enable_thinking": True,
            "reasoning_effort": "high",
            "is_verified": True,
            "verification_message": "Połączenie z Gemini działa poprawnie.",
        },
    )
    assert res_cloud.status_code == 201
    cloud_data = res_cloud.json()
    assert cloud_data["name"] == name_100
    assert cloud_data["is_verified"] is True
    assert cloud_data["verified_at"] is not None

    # 3. Name exceeding 100 chars must fail validation (422)
    res_too_long = await async_client.post(
        "/api/v1/settings/models",
        json={
            "name": "X" * 101,
            "kind": "cloud",
            "provider": "openai",
            "model_id": "gpt-4o-mini",
        },
    )
    assert res_too_long.status_code == 422


@pytest.mark.asyncio
async def test_single_model_auto_assignment_and_deletion_cleanup(
    async_client: httpx.AsyncClient,
):
    """Verify single-model rule on first create & delete-down-to-1, plus multi-model cleanup."""
    await _clear_registry()

    # Create 1st model -> auto-assigned as primary_model_id on all 4 tasks
    res1 = await async_client.post(
        "/api/v1/settings/models",
        json={
            "name": "Model Pierwszy",
            "kind": "local",
            "provider": "ollama",
            "model_id": "qwen2.5:14b",
        },
    )
    assert res1.status_code == 201
    id1 = res1.json()["id"]

    settings_after_1 = (await async_client.get("/api/v1/settings")).json()
    for task_key in ("job_parsing", "knowledge_base_parsing", "cv_generation", "cv_refinement"):
        assert settings_after_1["tasks_config"][task_key]["primary_model_id"] == id1

    # Create 2nd model -> existing assignments preserved
    res2 = await async_client.post(
        "/api/v1/settings/models",
        json={
            "name": "Model Drugi",
            "kind": "cloud",
            "provider": "gemini",
            "model_id": "gemini-2.5-flash",
        },
    )
    assert res2.status_code == 201
    id2 = res2.json()["id"]

    # Create 3rd model and assign id2 as primary and id3 as fallback on job_parsing
    res3 = await async_client.post(
        "/api/v1/settings/models",
        json={
            "name": "Model Trzeci",
            "kind": "cloud",
            "provider": "openai",
            "model_id": "gpt-4o-mini",
        },
    )
    assert res3.status_code == 201
    id3 = res3.json()["id"]

    patch_res = await async_client.patch(
        "/api/v1/settings",
        json={
            "tasks_config": {
                **settings_after_1["tasks_config"],
                "job_parsing": {
                    **settings_after_1["tasks_config"]["job_parsing"],
                    "primary_model_id": id2,
                    "fallback_model_id": id3,
                },
            }
        },
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["tasks_config"]["job_parsing"]["primary_model_id"] == id2
    assert patch_res.json()["tasks_config"]["job_parsing"]["fallback_model_id"] == id3

    # Delete id3 while 2 remain -> fallback_model_id cleared, primary id2 preserved on job_parsing
    del3 = await async_client.delete(f"/api/v1/settings/models/{id3}")
    assert del3.status_code == 204
    settings_after_del3 = (await async_client.get("/api/v1/settings")).json()
    assert settings_after_del3["tasks_config"]["job_parsing"]["primary_model_id"] == id2
    assert settings_after_del3["tasks_config"]["job_parsing"]["fallback_model_id"] is None

    # Delete id1 leaving only id2 -> single-model rule auto-assigns id2 to ALL 4 tasks
    del1 = await async_client.delete(f"/api/v1/settings/models/{id1}")
    assert del1.status_code == 204
    settings_after_del1 = (await async_client.get("/api/v1/settings")).json()
    for task_key in ("job_parsing", "knowledge_base_parsing", "cv_generation", "cv_refinement"):
        assert settings_after_del1["tasks_config"][task_key]["primary_model_id"] == id2
        assert settings_after_del1["tasks_config"][task_key]["fallback_model_id"] is None


@pytest.mark.asyncio
async def test_edit_verification_reset_and_duplicate_naming(async_client: httpx.AsyncClient):
    """Verify name edit keeps verified status, endpoint edit resets it, and copy suffixes work."""
    await _clear_registry()

    created = (
        await async_client.post(
            "/api/v1/settings/models",
            json={
                "name": "Główny Gemini",
                "kind": "cloud",
                "provider": "gemini",
                "model_id": "gemini-2.5-flash",
                "is_verified": True,
                "verification_message": "OK",
            },
        )
    ).json()
    model_uuid = created["id"]
    assert created["is_verified"] is True

    # Editing display name only keeps is_verified=True
    renamed = await async_client.put(
        f"/api/v1/settings/models/{model_uuid}",
        json={"name": "Gemini Szybki"},
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Gemini Szybki"
    assert renamed.json()["is_verified"] is True

    # Changing model_id without is_verified=True resets verification
    changed_id = await async_client.put(
        f"/api/v1/settings/models/{model_uuid}",
        json={"model_id": "gemini-2.5-pro"},
    )
    assert changed_id.status_code == 200
    assert changed_id.json()["is_verified"] is False
    assert changed_id.json()["verified_at"] is None

    # Duplicate once -> "(kopia)" and twice -> "(kopia 2)"
    dup1 = await async_client.post(f"/api/v1/settings/models/{model_uuid}/duplicate")
    assert dup1.status_code == 201
    assert dup1.json()["name"] == "Gemini Szybki (kopia)"
    assert dup1.json()["model_id"] == "gemini-2.5-pro"

    dup2 = await async_client.post(f"/api/v1/settings/models/{model_uuid}/duplicate")
    assert dup2.status_code == 201
    assert dup2.json()["name"] == "Gemini Szybki (kopia 2)"

    # 100-char model name duplication must truncate cleanly to <= 100 chars
    long_created = (
        await async_client.post(
            "/api/v1/settings/models",
            json={
                "name": "A" * 100,
                "kind": "local",
                "provider": "ollama",
                "model_id": "qwen2.5:7b",
            },
        )
    ).json()
    long_dup = await async_client.post(f"/api/v1/settings/models/{long_created['id']}/duplicate")
    assert long_dup.status_code == 201
    assert len(long_dup.json()["name"]) <= 100
    assert long_dup.json()["name"].endswith(" (kopia)")


@pytest.mark.asyncio
async def test_probe_unsaved_and_saved_models(async_client: httpx.AsyncClient):
    """Verify unsaved test probe and saved test probe updating is_verified + Gemini 4 max_tokens."""
    await _clear_registry()

    # 1. Unsaved Ollama probe
    mock_ollama_resp = MagicMock()
    mock_ollama_resp.status_code = 200
    mock_ollama_resp.json.return_value = {"models": [{"name": "qwen2.5:14b"}]}

    with patch("httpx.AsyncClient.get", new_callable=AsyncMock, return_value=mock_ollama_resp):
        unsaved_res = await async_client.post(
            "/api/v1/settings/models/test",
            json={
                "kind": "local",
                "provider": "ollama",
                "model_id": "qwen2.5:14b",
                "base_url": "http://mock-ollama:11434",
            },
        )
        assert unsaved_res.status_code == 200
        assert unsaved_res.json()["success"] is True
        assert unsaved_res.json()["model"] is None

    # 2. Saved Gemini 4 unverified model -> test probe verifies it & uses max_tokens=512
    saved = (
        await async_client.post(
            "/api/v1/settings/models",
            json={
                "name": "Gemini 4 Preview",
                "kind": "cloud",
                "provider": "gemini",
                "model_id": "gemini-4-flash-preview",
                "is_verified": False,
            },
        )
    ).json()

    mock_msg = MagicMock()
    mock_msg.content = "OK"
    mock_choice = MagicMock()
    mock_choice.message = mock_msg
    mock_completion = MagicMock()
    mock_completion.choices = [mock_choice]

    with (
        patch.object(settings, "GEMINI_API_KEY", "AIzaSyFakeTestKeyForUnitTests123456"),
        patch(
            "litellm.acompletion", new_callable=AsyncMock, return_value=mock_completion
        ) as mock_litellm,
    ):
        probe_res = await async_client.post(f"/api/v1/settings/models/{saved['id']}/test")
        assert probe_res.status_code == 200
        probe_data = probe_res.json()
        assert probe_data["success"] is True
        assert probe_data["model"]["is_verified"] is True
        assert probe_data["model"]["verified_at"] is not None
        assert mock_litellm.call_args.kwargs["max_tokens"] == 512


@pytest.mark.asyncio
async def test_patch_settings_rejects_unknown_model_id_and_llm_client_routing(
    async_client: httpx.AsyncClient,
):
    """Verify unknown UUID returns 400 on PATCH and LLMClient follows primary->fallback chain."""
    await _clear_registry()

    primary = (
        await async_client.post(
            "/api/v1/settings/models",
            json={
                "name": "Lokalny Primary",
                "kind": "local",
                "provider": "ollama",
                "model_id": "qwen2.5:14b",
                "base_url": "http://mock-ollama:11434",
            },
        )
    ).json()
    fallback = (
        await async_client.post(
            "/api/v1/settings/models",
            json={
                "name": "Chmurowy Fallback",
                "kind": "cloud",
                "provider": "gemini",
                "model_id": "gemini-2.5-flash",
            },
        )
    ).json()

    current = (await async_client.get("/api/v1/settings")).json()
    unknown_id = str(uuid.uuid4())
    bad_patch = await async_client.patch(
        "/api/v1/settings",
        json={
            "tasks_config": {
                **current["tasks_config"],
                "job_parsing": {
                    **current["tasks_config"]["job_parsing"],
                    "primary_model_id": unknown_id,
                },
            }
        },
    )
    assert bad_patch.status_code == 400

    # Assign primary + fallback on job_parsing
    ok_patch = await async_client.patch(
        "/api/v1/settings",
        json={
            "tasks_config": {
                **current["tasks_config"],
                "job_parsing": {
                    **current["tasks_config"]["job_parsing"],
                    "primary_model_id": primary["id"],
                    "fallback_model_id": fallback["id"],
                },
            }
        },
    )
    assert ok_patch.status_code == 200

    # Execute LLMClient with TEST_AI_PROVIDER="mock": primary fails -> fallback succeeds
    llm_client = LLMClient()
    llm_client.gemini_api_key = "AIzaSyFakeTestKeyForUnitTests123456"

    with (
        patch.object(settings, "TEST_AI_PROVIDER", "mock"),
        patch(
            "httpx.AsyncClient.post",
            new_callable=AsyncMock,
            side_effect=httpx.ConnectError("Ollama down"),
        ) as mock_ollama_post,
        patch.object(
            llm_client,
            "_call_litellm_json",
            new_callable=AsyncMock,
            return_value={"result": "from_fallback"},
        ) as mock_cloud_exec,
    ):
        out = await llm_client.generate_json(
            system_prompt="sys",
            user_prompt="user",
            task="job_parsing",
        )
        assert out == {"result": "from_fallback"}
        assert mock_ollama_post.await_count == 1
        assert mock_cloud_exec.await_count == 1

        # Explicit ai_model_id override targets only the chosen model
        mock_ollama_post.reset_mock()
        mock_cloud_exec.reset_mock()
        out_override = await llm_client.generate_json(
            system_prompt="sys",
            user_prompt="user",
            task="job_parsing",
            ai_model_id=fallback["id"],
        )
        assert out_override == {"result": "from_fallback"}
        assert mock_ollama_post.await_count == 0
        assert mock_cloud_exec.await_count == 1
