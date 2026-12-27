"""Resilient LLM orchestration client with local Ollama and Cloud API fallback."""

import asyncio
import json
import logging
import os
import re
from datetime import UTC
from typing import Any
from uuid import UUID

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

_NON_RETRYABLE_FORMAT_ERROR_TOKENS = (
    "401",
    "403",
    "429",
    "500",
    "502",
    "503",
    "504",
    "unauthorized",
    "authentication",
    "rate",
    "quota",
    "unavailable",
    "overloaded",
    "high demand",
    "api_key",
    "api key",
    "timeout",
    "timed out",
    "connect",
)


def _compute_bracket_stack(s: str) -> list[str]:
    """Track unclosed opening brackets ({ and [) while ignoring string contents."""
    stack: list[str] = []
    in_str = False
    esc = False
    for char in s:
        if in_str:
            if esc:
                esc = False
            elif char == "\\":
                esc = True
            elif char == '"':
                in_str = False
        else:
            if char == '"':
                in_str = True
            elif char in ("{", "["):
                stack.append(char)
            elif char in ("}", "]"):
                if stack:
                    if (char == "}" and stack[-1] == "{") or (char == "]" and stack[-1] == "["):
                        stack.pop()
    return stack


def repair_truncated_json(text: str) -> str:
    """Attempt to repair incomplete or truncated JSON string from LLM output."""
    if not text:
        return text

    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)

    # Strip any leading text before first '{' or '['
    start_brace = cleaned.find("{")
    start_bracket = cleaned.find("[")
    if start_brace != -1 and start_bracket != -1:
        start_idx = min(start_brace, start_bracket)
    elif start_brace != -1:
        start_idx = start_brace
    elif start_bracket != -1:
        start_idx = start_bracket
    else:
        start_idx = -1

    if start_idx > 0:
        cleaned = cleaned[start_idx:]

    # 1. Close open string if odd unescaped quote count
    in_str = False
    esc = False
    for char in cleaned:
        if in_str:
            if esc:
                esc = False
            elif char == "\\":
                esc = True
            elif char == '"':
                in_str = False
        else:
            if char == '"':
                in_str = True

    if in_str:
        if esc:
            cleaned = cleaned[:-1]
        cleaned = cleaned + '"'

    # Compute bracket stack
    stack = _compute_bracket_stack(cleaned)

    # 2. Remove hanging key or comma
    # If top of stack is '{', a trailing key without value, or key with colon but no value,
    # is invalid in JSON.
    if stack and stack[-1] == "{":
        # Key with colon and incomplete value or whitespace (e.g. , "key": or "key":)
        cleaned = re.sub(r",\s*\"[^\"]*\"\s*:\s*$", "", cleaned)
        cleaned = re.sub(r"(?<=\{)\s*\"[^\"]*\"\s*:\s*$", "", cleaned)
        # Dangling key without colon inside an object (e.g. , "key" or "key")
        cleaned = re.sub(r",\s*\"[^\"]*\"\s*$", "", cleaned)
        cleaned = re.sub(r"(?<=\{)\s*\"[^\"]*\"\s*$", "", cleaned)

    # Strip any trailing comma or dangling colon
    cleaned = re.sub(r",\s*$", "", cleaned)
    cleaned = re.sub(r":\s*$", "", cleaned)
    cleaned = re.sub(r",\s*$", "", cleaned)

    # Recompute stack after removals
    stack = _compute_bracket_stack(cleaned)

    # 3. Close open brackets in reverse order
    closing_map = {"{": "}", "[": "]"}
    for open_bracket in reversed(stack):
        cleaned += closing_map[open_bracket]

    return cleaned


def _extract_json_data(text: str) -> Any:
    """Safely extract and parse JSON object or array from LLM output, with truncation repair."""
    if not text:
        raise ValueError("Pusta odpowiedź z modelu")
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass

    match = re.search(r"(\{.*\}|\[.*\])", cleaned, re.DOTALL)
    if match:
        try:
            return json.loads(match.group(1))
        except json.JSONDecodeError:
            pass

    try:
        repaired = repair_truncated_json(cleaned)
        return json.loads(repaired)
    except Exception as e:
        logger.warning("Truncated JSON repair failed: %s (input: %.200s)", e, cleaned)
        if match:
            return json.loads(match.group(1))
        raise


def _log_litellm_usage(litellm_model: str, response: Any) -> None:
    """Log structured token usage telemetry from a LiteLLM completion response."""
    usage = getattr(response, "usage", None)
    if usage is None:
        return
    prompt_tokens = getattr(usage, "prompt_tokens", None)
    completion_tokens = getattr(usage, "completion_tokens", None)
    total_tokens = getattr(usage, "total_tokens", None)
    if not any(isinstance(v, int) for v in (prompt_tokens, completion_tokens, total_tokens)):
        return

    extra_parts: list[str] = []
    comp_details = getattr(usage, "completion_tokens_details", None)
    reasoning_tokens = getattr(comp_details, "reasoning_tokens", None) if comp_details else None
    if isinstance(reasoning_tokens, int) and reasoning_tokens > 0:
        extra_parts.append(f"reasoning={reasoning_tokens}")

    prompt_details = getattr(usage, "prompt_tokens_details", None)
    cached_tokens = getattr(prompt_details, "cached_tokens", None) if prompt_details else None
    if isinstance(cached_tokens, int) and cached_tokens > 0:
        extra_parts.append(f"cached={cached_tokens}")

    extra_suffix = f" ({', '.join(extra_parts)})" if extra_parts else ""
    logger.info(
        "LLM usage [%s]: prompt=%s completion=%s total=%s%s",
        litellm_model,
        prompt_tokens if isinstance(prompt_tokens, int) else "?",
        completion_tokens if isinstance(completion_tokens, int) else "?",
        total_tokens if isinstance(total_tokens, int) else "?",
        extra_suffix,
    )


def _log_ollama_usage(model_name: str, data: dict[str, Any]) -> None:
    """Log structured token usage telemetry from an Ollama /api/generate response."""
    prompt_eval = data.get("prompt_eval_count")
    eval_count = data.get("eval_count")
    if not isinstance(prompt_eval, int) and not isinstance(eval_count, int):
        return
    total = (
        prompt_eval + eval_count
        if isinstance(prompt_eval, int) and isinstance(eval_count, int)
        else "?"
    )
    logger.info(
        "LLM usage [ollama/%s]: prompt=%s completion=%s total=%s",
        model_name,
        prompt_eval if isinstance(prompt_eval, int) else "?",
        eval_count if isinstance(eval_count, int) else "?",
        total,
    )


class LLMClient:
    """Orchestrates structured LLM invocations with automatic fallback."""

    def __init__(self) -> None:
        self.gemini_api_key = settings.GEMINI_API_KEY
        self.openai_api_key = settings.OPENAI_API_KEY
        self.openrouter_api_key = settings.OPENROUTER_API_KEY
        self._http_client: httpx.AsyncClient | None = None
        self._http_client_loop: asyncio.AbstractEventLoop | None = None

    async def _get_http_client(self) -> httpx.AsyncClient:
        """Lazily initialize or refresh a shared httpx.AsyncClient bound to the active loop."""
        current_loop = asyncio.get_running_loop()
        if (
            self._http_client is None
            or self._http_client.is_closed
            or self._http_client_loop is not current_loop
        ):
            self._http_client = httpx.AsyncClient()
            self._http_client_loop = current_loop
        return self._http_client

    async def close(self) -> None:
        """Close shared HTTP client gracefully."""
        if self._http_client is not None and not self._http_client.is_closed:
            await self._http_client.aclose()
        self._http_client = None
        self._http_client_loop = None

    async def _call_litellm_once_with_503_retry(
        self,
        *,
        litellm_model: str,
        api_key: str,
        messages: list[dict[str, Any]],
        response_format: dict[str, Any] | None,
        max_tokens: int,
        timeout: float,
        temperature: float | None = 0.2,
        extra_kwargs: dict[str, Any],
    ) -> Any:
        """Execute litellm.acompletion with a single short retry on transient 503 spikes."""
        import litellm

        completion_kwargs: dict[str, Any] = {
            "model": litellm_model,
            "api_key": api_key,
            "messages": messages,
            "max_tokens": max_tokens,
            "timeout": timeout,
            **extra_kwargs,
        }
        if response_format is not None:
            completion_kwargs["response_format"] = response_format
        if temperature is not None:
            completion_kwargs["temperature"] = temperature

        for attempt in range(2):
            try:
                response = await litellm.acompletion(**completion_kwargs)
                _log_litellm_usage(litellm_model, response)
                message = response.choices[0].message
                content = message.content or getattr(message, "reasoning_content", None) or ""
                return _extract_json_data(content)
            except Exception as err:
                err_lower = str(err).lower()
                is_transient_503 = any(
                    tok in err_lower for tok in ("503", "unavailable", "high demand", "overloaded")
                )
                if attempt == 0 and is_transient_503:
                    logger.warning(
                        "Cloud provider (%s) returned transient 503/unavailable, retrying once: %s",
                        litellm_model,
                        err,
                    )
                    await asyncio.sleep(2.0)
                    continue
                raise

    async def _call_litellm_json(
        self,
        *,
        litellm_model: str,
        api_key: str,
        system_prompt: str,
        user_prompt: str,
        max_tokens: int,
        timeout: float,
        temperature: float | None = 0.2,
        response_schema: dict[str, Any] | None,
        extra_kwargs: dict[str, Any],
        attachments: list[dict[str, str]] | None = None,
    ) -> Any:
        """Invoke LiteLLM completion with structured json_schema and json_object fallback."""
        import litellm

        litellm.drop_params = True
        user_content: str | list[dict[str, Any]]
        if attachments:
            parts: list[dict[str, Any]] = [{"type": "text", "text": user_prompt}]
            for att in attachments:
                mime = (att.get("mime_type") or "application/pdf").strip()
                b64 = (att.get("data_base64") or "").strip()
                if not b64:
                    continue
                if mime.startswith("image/"):
                    parts.append(
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:{mime};base64,{b64}"},
                        }
                    )
                else:
                    parts.append(
                        {
                            "type": "file",
                            "file": {"file_data": f"data:{mime};base64,{b64}"},
                        }
                    )
            user_content = parts
        else:
            user_content = user_prompt

        messages: list[dict[str, Any]] = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ]
        if response_schema:
            structured_format: dict[str, Any] = {
                "type": "json_schema",
                "json_schema": {
                    "name": "structured_output",
                    "schema": response_schema,
                },
            }
            try:
                return await self._call_litellm_once_with_503_retry(
                    litellm_model=litellm_model,
                    api_key=api_key,
                    messages=messages,
                    response_format=structured_format,
                    max_tokens=max_tokens,
                    timeout=timeout,
                    temperature=temperature,
                    extra_kwargs=extra_kwargs,
                )
            except Exception as schema_err:
                err_lower = str(schema_err).lower()
                if any(tok in err_lower for tok in _NON_RETRYABLE_FORMAT_ERROR_TOKENS):
                    raise
                logger.warning(
                    "Cloud provider rejected json_schema format (%s), "
                    "falling back to json_object: %s",
                    litellm_model,
                    schema_err,
                )

        try:
            return await self._call_litellm_once_with_503_retry(
                litellm_model=litellm_model,
                api_key=api_key,
                messages=messages,
                response_format={"type": "json_object"},
                max_tokens=max_tokens,
                timeout=timeout,
                temperature=temperature,
                extra_kwargs=extra_kwargs,
            )
        except Exception as obj_err:
            if not litellm_model.startswith("openrouter/"):
                raise
            err_lower = str(obj_err).lower()
            if any(tok in err_lower for tok in _NON_RETRYABLE_FORMAT_ERROR_TOKENS):
                raise
            logger.warning(
                "OpenRouter model rejected json_object format (%s), "
                "retrying without response_format: %s",
                litellm_model,
                obj_err,
            )
            return await self._call_litellm_once_with_503_retry(
                litellm_model=litellm_model,
                api_key=api_key,
                messages=messages,
                response_format=None,
                max_tokens=max_tokens,
                timeout=timeout,
                temperature=temperature,
                extra_kwargs=extra_kwargs,
            )

    async def _resolve_runtime_config(self, task: str | None = None) -> dict[str, Any]:
        """Resolve current runtime settings strictly from database AppSettings.

        If task is specified and configured in db_setting.tasks_config, extracts
        task-specific routing_mode, local_model, and cloud_model configurations.
        Otherwise falls back to global AppSettings fields.
        """
        cfg: dict[str, Any] = {
            "auto_parse_mode": "",
            "ollama_base_url": "",
            "ollama_model": "",
            "api_provider": "",
            "api_model": "",
            "routing_mode": "",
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
        try:
            from sqlalchemy import select

            from app.database import async_session_factory
            from app.models.ai_model import AIModel
            from app.models.settings import AppSettings

            async with async_session_factory() as session:
                stmt = select(AppSettings).where(AppSettings.id == 1)
                res = await session.execute(stmt)
                db_setting = res.scalar_one_or_none()
                if db_setting:
                    if db_setting.auto_parse_mode:
                        cfg["auto_parse_mode"] = db_setting.auto_parse_mode
                    if db_setting.ollama_base_url:
                        cfg["ollama_base_url"] = db_setting.ollama_base_url.rstrip("/")
                    if db_setting.ollama_model:
                        cfg["ollama_model"] = db_setting.ollama_model
                    if db_setting.api_provider:
                        cfg["api_provider"] = db_setting.api_provider
                    if db_setting.api_model:
                        cfg["api_model"] = db_setting.api_model

                    tasks_dict = db_setting.tasks_config
                    if task and isinstance(tasks_dict, dict):
                        task_data = tasks_dict.get(task)
                        if (
                            task == "job_matching"
                            and (
                                not isinstance(task_data, dict)
                                or (
                                    not task_data.get("primary_model_id")
                                    and not task_data.get("fallback_model_id")
                                )
                            )
                            and isinstance(tasks_dict.get("job_parsing"), dict)
                        ):
                            task_data = tasks_dict["job_parsing"]
                        if isinstance(task_data, dict):
                            routing = task_data.get("routing_mode", "fallback")
                            cfg["routing_mode"] = routing
                            if routing == "local":
                                cfg["auto_parse_mode"] = "auto_ollama_only"
                            elif routing == "cloud":
                                cfg["auto_parse_mode"] = "auto_api_only"
                            elif routing == "fallback":
                                cfg["auto_parse_mode"] = "auto_ollama_fallback_api"

                            loc_model = task_data.get("local_model")
                            if isinstance(loc_model, dict):
                                if loc_model.get("model"):
                                    cfg["ollama_model"] = loc_model["model"]
                                if loc_model.get("context_window"):
                                    cfg["local_context_window"] = loc_model["context_window"]
                                if "enable_thinking" in loc_model:
                                    cfg["local_enable_thinking"] = bool(
                                        loc_model["enable_thinking"]
                                    )
                                if loc_model.get("reasoning_effort"):
                                    cfg["local_reasoning_effort"] = loc_model["reasoning_effort"]
                                if loc_model.get("thinking_budget") is not None:
                                    cfg["local_thinking_budget"] = loc_model["thinking_budget"]

                            cld_model = task_data.get("cloud_model")
                            if isinstance(cld_model, dict):
                                if cld_model.get("provider"):
                                    cfg["api_provider"] = cld_model["provider"]
                                if cld_model.get("model"):
                                    cfg["api_model"] = cld_model["model"]
                                if cld_model.get("context_window"):
                                    cfg["cloud_context_window"] = cld_model["context_window"]
                                if "enable_thinking" in cld_model:
                                    cfg["cloud_enable_thinking"] = bool(
                                        cld_model["enable_thinking"]
                                    )
                                if cld_model.get("reasoning_effort"):
                                    cfg["cloud_reasoning_effort"] = cld_model["reasoning_effort"]
                                if cld_model.get("thinking_budget") is not None:
                                    cfg["cloud_thinking_budget"] = cld_model["thinking_budget"]

                            # Resolve new AIModel registry references for this task
                            primary_raw = task_data.get("primary_model_id")
                            fallback_raw = task_data.get("fallback_model_id")
                            ordered_ids: list[UUID] = []
                            for raw_id in (primary_raw, fallback_raw):
                                if raw_id:
                                    try:
                                        parsed_id = UUID(str(raw_id))
                                        if parsed_id not in ordered_ids:
                                            ordered_ids.append(parsed_id)
                                    except (ValueError, TypeError):
                                        pass

                            resolved_models: list[AIModel] = []
                            if ordered_ids:
                                m_stmt = select(AIModel).where(AIModel.id.in_(ordered_ids))
                                m_res = await session.execute(m_stmt)
                                by_id = {m.id: m for m in m_res.scalars().all()}
                                for uid in ordered_ids:
                                    if uid in by_id:
                                        resolved_models.append(by_id[uid])

                            if not resolved_models:
                                all_stmt = select(AIModel).order_by(AIModel.created_at.asc())
                                all_models = list((await session.execute(all_stmt)).scalars().all())
                                if len(all_models) == 1:
                                    resolved_models = all_models

                            if resolved_models:
                                cfg["model_chain"] = [
                                    self._ai_model_to_spec(m, cfg["ollama_base_url"])
                                    for m in resolved_models
                                ]
                                primary_spec = cfg["model_chain"][0]
                                cfg["routing_mode"] = primary_spec["kind"]
                                if len(cfg["model_chain"]) > 1 and (
                                    primary_spec["kind"] == "local"
                                    and cfg["model_chain"][1]["kind"] == "cloud"
                                ):
                                    cfg["routing_mode"] = "fallback"
        except Exception as e:
            logger.warning("Could not read AppSettings from database: %s", e)
        return cfg

    @staticmethod
    def _ai_model_to_spec(model_row: Any, default_ollama_base_url: str) -> dict[str, Any]:
        """Convert an AIModel ORM instance into an internal execution spec dict."""
        base_url = (model_row.base_url or default_ollama_base_url or "").strip().rstrip("/")
        return {
            "id": str(model_row.id),
            "name": model_row.name,
            "kind": model_row.kind,
            "provider": model_row.provider,
            "model_id": model_row.model_id,
            "base_url": base_url,
            "context_window": model_row.context_window,
            "enable_thinking": bool(model_row.enable_thinking),
            "reasoning_effort": model_row.reasoning_effort or "medium",
            "thinking_budget": model_row.thinking_budget,
        }

    async def _resolve_model_by_id(
        self,
        ai_model_id: UUID | str,
        default_ollama_base_url: str,
    ) -> dict[str, Any] | None:
        """Load a single AIModel spec by ID from the database."""
        try:
            parsed_id = UUID(str(ai_model_id))
        except (ValueError, TypeError):
            return None

        try:
            from sqlalchemy import select

            from app.database import async_session_factory
            from app.models.ai_model import AIModel

            async with async_session_factory() as session:
                stmt = select(AIModel).where(AIModel.id == parsed_id)
                res = await session.execute(stmt)
                model_row = res.scalar_one_or_none()
                if model_row is None:
                    return None
                return self._ai_model_to_spec(model_row, default_ollama_base_url)
        except Exception as exc:
            logger.warning("Could not load AIModel '%s': %s", ai_model_id, exc)
            return None

    async def get_effective_context_window(
        self,
        *,
        task: str | None = None,
        ai_model_id: UUID | str | None = None,
    ) -> int:
        """Return effective context window for the active model/task (used for prompt budgets)."""
        profile = await self.get_effective_model_profile(task=task, ai_model_id=ai_model_id)
        return int(profile["context_window"])

    async def get_effective_model_profile(
        self,
        *,
        task: str | None = None,
        provider: str | None = None,
        model: str | None = None,
        ai_model_id: UUID | str | None = None,
        context_window: int | None = None,
    ) -> dict[str, Any]:
        """Resolve effective execution profile (kind, provider, model_id, context_window)."""
        runtime_cfg = await self._resolve_runtime_config(task=task)

        if ai_model_id is not None:
            spec = await self._resolve_model_by_id(
                ai_model_id, runtime_cfg.get("ollama_base_url", "")
            )
            if spec:
                return {
                    "kind": str(spec.get("kind") or "cloud"),
                    "provider": str(spec.get("provider") or ""),
                    "model_id": str(spec.get("model_id") or ""),
                    "context_window": int(context_window or spec.get("context_window") or 32768),
                }

        if provider in ("local", "ollama"):
            return {
                "kind": "local",
                "provider": "ollama",
                "model_id": str(model or runtime_cfg.get("ollama_model") or ""),
                "context_window": int(
                    context_window or runtime_cfg.get("local_context_window") or 32768
                ),
            }

        if provider in ("gemini", "openai", "openrouter", "api"):
            eff_prov = (
                provider
                if provider in ("gemini", "openai", "openrouter")
                else str(runtime_cfg.get("api_provider") or "gemini")
            )
            return {
                "kind": "cloud",
                "provider": eff_prov,
                "model_id": str(model or runtime_cfg.get("api_model") or ""),
                "context_window": int(
                    context_window or runtime_cfg.get("cloud_context_window") or 32768
                ),
            }

        model_chain = runtime_cfg.get("model_chain")
        if isinstance(model_chain, list) and model_chain:
            primary = model_chain[0]
            return {
                "kind": str(primary.get("kind") or "cloud"),
                "provider": str(primary.get("provider") or ""),
                "model_id": str(model or primary.get("model_id") or ""),
                "context_window": int(context_window or primary.get("context_window") or 32768),
            }

        routing_mode = runtime_cfg.get("routing_mode")
        auto_mode = runtime_cfg.get("auto_parse_mode")
        is_cloud = routing_mode == "cloud" or auto_mode == "auto_api_only"
        if is_cloud:
            return {
                "kind": "cloud",
                "provider": str(runtime_cfg.get("api_provider") or "gemini"),
                "model_id": str(model or runtime_cfg.get("api_model") or ""),
                "context_window": int(
                    context_window or runtime_cfg.get("cloud_context_window") or 32768
                ),
            }

        return {
            "kind": "local",
            "provider": "ollama",
            "model_id": str(model or runtime_cfg.get("ollama_model") or ""),
            "context_window": int(
                context_window or runtime_cfg.get("local_context_window") or 32768
            ),
        }

    async def _execute_spec(
        self,
        *,
        spec: dict[str, Any],
        system_prompt: str,
        user_prompt: str,
        enable_thinking: bool | None,
        timeout: float | None,
        custom_key: str | None,
        context_window: int | None,
        max_tokens: int | None,
        task: str | None,
        response_schema: dict[str, Any] | None,
        temperature: float | None,
        attachments: list[dict[str, str]] | None = None,
    ) -> Any:
        """Execute a single ResolvedModelSpec (local Ollama or cloud Gemini/OpenAI)."""
        kind = spec["kind"]
        prov = spec["provider"]
        model_name = spec["model_id"]
        eff_thinking = (
            bool(spec["enable_thinking"]) if enable_thinking is None else bool(enable_thinking)
        )
        eff_ctx = context_window or int(spec["context_window"] or 32768)
        eff_effort = spec.get("reasoning_effort") or "medium"
        eff_budget = spec.get("thinking_budget")

        if kind == "local":
            if attachments and any(
                not (att.get("mime_type") or "").startswith("image/") for att in attachments
            ):
                raise RuntimeError(
                    "Model lokalny Ollama nie obsługuje multimodalnych załączników PDF."
                )
            base_url = spec.get("base_url") or ""
            if not base_url:
                raise RuntimeError(
                    "Adres serwera Ollama (ollama_base_url) nie został skonfigurowany."
                )
            ollama_timeout = timeout if timeout is not None else (300.0 if eff_thinking else 120.0)
            if task == "job_parsing" and not eff_thinking and context_window is None:
                eff_ctx = min(eff_ctx, 8192)
            eff_max_tokens = max_tokens or min(eff_ctx, 16384)
            if eff_thinking:
                eff_max_tokens = min(max(eff_max_tokens, 4096), eff_ctx)
            options_payload: dict[str, Any] = {
                "num_ctx": eff_ctx,
                "num_predict": eff_max_tokens,
                "temperature": temperature if temperature is not None else 0.2,
                "repeat_penalty": 1.15,
            }
            client = await self._get_http_client()
            ollama_format: dict[str, Any] | str = response_schema if response_schema else "json"
            ollama_payload: dict[str, Any] = {
                "model": model_name,
                "system": system_prompt,
                "prompt": user_prompt,
                "stream": False,
                "format": ollama_format,
                "think": eff_thinking,
                "options": options_payload,
            }
            resp = await client.post(
                f"{base_url}/api/generate",
                json=ollama_payload,
                timeout=ollama_timeout,
            )
            if resp.status_code == 400 and response_schema is not None:
                retry_payload = {**ollama_payload, "format": "json"}
                resp = await client.post(
                    f"{base_url}/api/generate",
                    json=retry_payload,
                    timeout=ollama_timeout,
                )
            if resp.status_code != 200:
                raise RuntimeError(
                    f"Serwer Ollama zwrócił kod HTTP {resp.status_code}: {resp.text}"
                )
            data = resp.json()
            _log_ollama_usage(model_name, data)
            raw_response = data.get("response", "").strip()
            if not raw_response:
                raw_response = data.get("thinking", "").strip()
            if not raw_response:
                raise RuntimeError("Model lokalny zwrócił pustą odpowiedź")
            return _extract_json_data(raw_response)

        # Cloud execution (gemini / openai / openrouter)
        if prov == "gemini":
            api_key = custom_key or self.gemini_api_key
            env_name = "GEMINI_API_KEY"
        elif prov == "openrouter":
            api_key = custom_key or self.openrouter_api_key
            env_name = "OPENROUTER_API_KEY"
        else:
            api_key = custom_key or self.openai_api_key
            env_name = "OPENAI_API_KEY"
        if not api_key or api_key.startswith("your_") or len(api_key.strip()) <= 10:
            raise RuntimeError(f"Brak skonfigurowanego lub poprawny klucz {env_name} w pliku .env.")

        cloud_timeout = timeout if timeout is not None else (180.0 if eff_thinking else 90.0)
        default_cloud_cap = 32768 if (eff_thinking or task == "cv_generation") else 16384
        eff_max_tokens = max_tokens or min(eff_ctx, default_cloud_cap)
        extra_kwargs: dict[str, Any] = {}

        if prov == "gemini":
            litellm_model = (
                model_name if model_name.startswith("gemini/") else f"gemini/{model_name}"
            )
            is_gemini_3_plus = bool(re.search(r"gemini-[3-9]", litellm_model.lower()))
            is_gemini_reasoning = bool(re.search(r"gemini-(?:2\.5|[3-9])", litellm_model.lower()))
            if is_gemini_reasoning:
                max_cap = min(eff_ctx, 65536)
                eff_max_tokens = min(max(eff_max_tokens, 4096), max_cap)
            if eff_thinking:
                extra_kwargs["reasoning_effort"] = eff_effort
                # Avoid mixing thinking_budget with reasoning_effort on Gemini 3+/4
                if not is_gemini_3_plus and eff_budget is not None and eff_budget > 0:
                    extra_kwargs["thinking_budget"] = eff_budget
            eff_temp: float | None = None if is_gemini_3_plus else temperature
        elif prov == "openrouter":
            litellm_model = (
                model_name if model_name.startswith("openrouter/") else f"openrouter/{model_name}"
            )
            extra_kwargs["extra_headers"] = {"X-Title": "KandidFlow"}
            if eff_thinking:
                extra_kwargs["reasoning_effort"] = eff_effort
                eff_max_tokens = min(max(eff_max_tokens, 4096), eff_ctx)
            eff_temp = temperature
        else:
            litellm_model = model_name
            if eff_thinking and any(
                m in model_name.lower() for m in ("o1", "o3", "o4", "gpt-5", "reasoning")
            ):
                extra_kwargs["reasoning_effort"] = eff_effort
                eff_max_tokens = min(max(eff_max_tokens, 4096), eff_ctx)
            eff_temp = temperature

        return await self._call_litellm_json(
            litellm_model=litellm_model,
            api_key=api_key,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            max_tokens=eff_max_tokens,
            timeout=cloud_timeout,
            temperature=eff_temp,
            response_schema=response_schema,
            extra_kwargs=extra_kwargs,
            attachments=attachments,
        )

    async def _execute_model_chain(
        self,
        *,
        chain: list[dict[str, Any]],
        system_prompt: str,
        user_prompt: str,
        fallback_data: dict[str, Any] | list[dict[str, Any]] | None,
        enable_thinking: bool | None,
        timeout: float | None,
        custom_key: str | None,
        context_window: int | None,
        max_tokens: int | None,
        task: str | None,
        response_schema: dict[str, Any] | None,
        temperature: float | None,
        attachments: list[dict[str, str]] | None = None,
    ) -> Any:
        """Execute a prioritized list of AIModel specs, falling back on error."""
        errors: list[str] = []
        for spec in chain:
            try:
                return await self._execute_spec(
                    spec=spec,
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    enable_thinking=enable_thinking,
                    timeout=timeout,
                    custom_key=custom_key,
                    context_window=context_window,
                    max_tokens=max_tokens,
                    task=task,
                    response_schema=response_schema,
                    temperature=temperature,
                    attachments=attachments,
                )
            except Exception as err:
                label = (
                    f"Silnik lokalny (Ollama: {spec['model_id']})"
                    if spec["kind"] == "local"
                    else f"Silnik chmurowy ({spec['provider'].upper()}: {spec['model_id']})"
                )
                logger.warning("AI execution failed for %s: %s", label, err)
                errors.append(f"{label}: {err}")

        if fallback_data is not None:
            logger.info("Using baseline fallback schema after model chain errors")
            return fallback_data

        raise RuntimeError(
            "Niepowodzenie przetwarzania przez model AI. Szczegóły błędów:\n - "
            + "\n - ".join(errors)
        )

    async def generate_json(
        self,
        system_prompt: str,
        user_prompt: str,
        fallback_data: dict[str, Any] | list[dict[str, Any]] | None = None,
        provider: str | None = None,
        model: str | None = None,
        enable_thinking: bool | None = None,
        timeout: float | None = None,
        api_key: str | None = None,
        context_window: int | None = None,
        max_tokens: int | None = None,
        task: str | None = None,
        response_schema: dict[str, Any] | None = None,
        temperature: float | None = 0.2,
        ai_model_id: UUID | str | None = None,
        attachments: list[dict[str, str]] | None = None,
    ) -> Any:
        """Attempt local Ollama or specified provider; fall back to cloud API or fallback data."""
        runtime_cfg = await self._resolve_runtime_config(task=task)
        effective_auto_parse_mode = runtime_cfg["auto_parse_mode"]
        effective_ollama_base_url = runtime_cfg["ollama_base_url"]
        effective_ollama_model = runtime_cfg["ollama_model"]
        effective_api_provider = runtime_cfg["api_provider"]
        effective_api_model = runtime_cfg["api_model"]
        routing_mode = runtime_cfg.get("routing_mode")

        custom_key = api_key.strip() if (api_key and api_key.strip()) else None

        # Explicit AIModel registry ID override takes precedence
        if ai_model_id is not None:
            explicit_spec = await self._resolve_model_by_id(ai_model_id, effective_ollama_base_url)
            if explicit_spec is None:
                raise RuntimeError(f"Wybrany model AI ({ai_model_id}) nie istnieje w bazie modeli.")
            return await self._execute_model_chain(
                chain=[explicit_spec],
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                fallback_data=fallback_data,
                enable_thinking=enable_thinking,
                timeout=timeout,
                custom_key=custom_key,
                context_window=context_window,
                max_tokens=max_tokens,
                task=task,
                response_schema=response_schema,
                temperature=temperature,
                attachments=attachments,
            )

        model_chain = runtime_cfg.get("model_chain")
        test_ai_override = os.getenv("PYTEST_CURRENT_TEST") and getattr(
            settings, "TEST_AI_PROVIDER", "local"
        ).lower().strip() in ("local", "cloud")
        if (
            isinstance(model_chain, list)
            and model_chain
            and provider is None
            and model is None
            and not test_ai_override
        ):
            return await self._execute_model_chain(
                chain=model_chain,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                fallback_data=fallback_data,
                enable_thinking=enable_thinking,
                timeout=timeout,
                custom_key=custom_key,
                context_window=context_window,
                max_tokens=max_tokens,
                task=task,
                response_schema=response_schema,
                temperature=temperature,
                attachments=attachments,
            )

        # Resolve provider for "local", "api", or test environment routing
        effective_provider = provider
        if effective_provider is None and routing_mode:
            if routing_mode == "local":
                effective_provider = "local"
            elif routing_mode == "cloud":
                effective_provider = effective_api_provider or "gemini"
            elif routing_mode == "fallback":
                effective_provider = None

        if os.getenv("PYTEST_CURRENT_TEST"):
            test_ai_provider = getattr(settings, "TEST_AI_PROVIDER", "local").lower().strip()
            if test_ai_provider == "local":
                effective_provider = "local"
            elif test_ai_provider == "cloud":
                effective_provider = effective_api_provider or "gemini"

        if effective_provider == "api":
            if custom_key:
                if custom_key.startswith("AIza"):
                    effective_provider = "gemini"
                elif custom_key.startswith("sk-or-"):
                    effective_provider = "openrouter"
                elif custom_key.startswith("sk-"):
                    effective_provider = "openai"
                else:
                    effective_provider = effective_api_provider or "gemini"
            else:
                if effective_api_provider in ("gemini", "openai", "openrouter"):
                    effective_provider = effective_api_provider
                elif bool(self.gemini_api_key and len(self.gemini_api_key) > 10):
                    effective_provider = "gemini"
                elif bool(self.openai_api_key and len(self.openai_api_key) > 10):
                    effective_provider = "openai"
                elif bool(self.openrouter_api_key and len(self.openrouter_api_key) > 10):
                    effective_provider = "openrouter"
                else:
                    effective_provider = "gemini"

        # 1. Attempt local Ollama
        should_use_ollama = effective_provider in ("local", "ollama") or (
            effective_provider is None
            and effective_auto_parse_mode in ("auto_ollama_fallback_api", "auto_ollama_only")
        )
        local_error_detail: str | None = None
        if should_use_ollama and not (
            attachments
            and any(not (att.get("mime_type") or "").startswith("image/") for att in attachments)
        ):
            ollama_target_model = model or effective_ollama_model
            if not effective_ollama_base_url:
                local_error_detail = (
                    "Adres serwera Ollama (ollama_base_url) nie został "
                    "skonfigurowany w bazie danych."
                )
                logger.warning(local_error_detail)
                if (
                    effective_provider in ("local", "ollama")
                    or effective_auto_parse_mode == "auto_ollama_only"
                ):
                    raise RuntimeError(local_error_detail)
            elif not ollama_target_model:
                local_error_detail = (
                    "Model Ollama (ollama_model) nie został skonfigurowany w bazie danych."
                )
                logger.warning(local_error_detail)
                if (
                    effective_provider in ("local", "ollama")
                    or effective_auto_parse_mode == "auto_ollama_only"
                ):
                    raise RuntimeError(local_error_detail)
            else:
                eff_local_enable_thinking = (
                    bool(runtime_cfg.get("local_enable_thinking", False))
                    if enable_thinking is None
                    else bool(enable_thinking)
                )
                ollama_think = eff_local_enable_thinking
                ollama_timeout = (
                    timeout if timeout is not None else (300.0 if ollama_think else 120.0)
                )
                eff_context_window = (
                    context_window or runtime_cfg.get("local_context_window") or 32768
                )
                if task == "job_parsing" and not ollama_think and context_window is None:
                    eff_context_window = min(eff_context_window, 8192)
                eff_max_tokens = max_tokens or min(eff_context_window, 16384)
                options_payload: dict[str, Any] = {
                    "num_ctx": eff_context_window,
                    "num_predict": eff_max_tokens,
                    "temperature": temperature if temperature is not None else 0.2,
                    "repeat_penalty": 1.15,
                }
                try:
                    client = await self._get_http_client()
                    ollama_format: dict[str, Any] | str = (
                        response_schema if response_schema else "json"
                    )
                    ollama_payload: dict[str, Any] = {
                        "model": ollama_target_model,
                        "system": system_prompt,
                        "prompt": user_prompt,
                        "stream": False,
                        "format": ollama_format,
                        "think": ollama_think,
                        "options": options_payload,
                    }
                    resp = await client.post(
                        f"{effective_ollama_base_url}/api/generate",
                        json=ollama_payload,
                        timeout=ollama_timeout,
                    )
                    if resp.status_code == 400 and response_schema is not None:
                        logger.warning(
                            "Ollama returned HTTP 400 with response_schema (%s); "
                            "retrying with format='json'",
                            ollama_target_model,
                        )
                        retry_payload = {**ollama_payload, "format": "json"}
                        resp = await client.post(
                            f"{effective_ollama_base_url}/api/generate",
                            json=retry_payload,
                            timeout=ollama_timeout,
                        )
                    if resp.status_code == 200:
                        data = resp.json()
                        _log_ollama_usage(ollama_target_model, data)
                        raw_response = data.get("response", "").strip()
                        # Fallback to thinking tokens if reasoning model generated JSON in think
                        if not raw_response:
                            raw_response = data.get("thinking", "").strip()
                        if raw_response:
                            return _extract_json_data(raw_response)
                        else:
                            local_error_detail = "Model lokalny zwrócił pustą odpowiedź"
                    else:
                        local_error_detail = (
                            f"Serwer Ollama zwrócił kod HTTP {resp.status_code}: {resp.text}"
                        )
                        logger.warning(
                            "Local Ollama returned HTTP %s: %s", resp.status_code, resp.text
                        )
                except httpx.TimeoutException:
                    local_error_detail = (
                        f"Przekroczono limit czasu oczekiwania na odpowiedź modelu lokalnego "
                        f"({int(ollama_timeout)}s). Spróbuj wyłączyć 'Tryb namysłu' "
                        "lub użyć szybszego modelu."
                    )
                    logger.warning(
                        "Local Ollama request timed out (%s, %ss)",
                        ollama_target_model,
                        ollama_timeout,
                    )
                except (json.JSONDecodeError, ValueError) as json_err:
                    local_error_detail = (
                        "Model lokalny wygenerował niepełny lub uszkodzony JSON "
                        f"(prawdopodobne ucięcie tokenów): {json_err}"
                    )
                    logger.warning(
                        "Local Ollama JSON extraction failed (%s): %s",
                        ollama_target_model,
                        json_err,
                    )
                except httpx.ConnectError:
                    local_error_detail = (
                        f"Nie udało się nawiązać połączenia z serwerem Ollama pod adresem "
                        f"{effective_ollama_base_url}. Upewnij się, że lokalna usługa Ollama "
                        "jest uruchomiona na maszynie hosta ('ollama serve')."
                    )
                    logger.warning("Local Ollama connection failed (%s)", effective_ollama_base_url)
                except Exception as err:
                    local_error_detail = f"Błąd wykonania zapytania do Ollama: {err}"
                    logger.warning("Local Ollama request failed (%s): %s", ollama_target_model, err)

        # 2. Cloud Fallback if configured (only with valid non-placeholder keys)
        gemini_key = (
            custom_key if (effective_provider == "gemini" and custom_key) else self.gemini_api_key
        )
        openai_key = (
            custom_key if (effective_provider == "openai" and custom_key) else self.openai_api_key
        )
        openrouter_key = (
            custom_key
            if (effective_provider == "openrouter" and custom_key)
            else self.openrouter_api_key
        )

        has_valid_gemini = bool(
            gemini_key and not gemini_key.startswith("your_") and len(gemini_key.strip()) > 10
        )
        has_valid_openai = bool(
            openai_key and not openai_key.startswith("your_") and len(openai_key.strip()) > 10
        )
        has_valid_openrouter = bool(
            openrouter_key
            and not openrouter_key.startswith("your_")
            and len(openrouter_key.strip()) > 10
        )

        eff_cloud_enable_thinking = (
            bool(runtime_cfg.get("cloud_enable_thinking", False))
            if enable_thinking is None
            else bool(enable_thinking)
        )
        cloud_timeout = (
            timeout if timeout is not None else (120.0 if eff_cloud_enable_thinking else 60.0)
        )
        eff_cloud_context_window = (
            context_window or runtime_cfg.get("cloud_context_window") or 32768
        )
        eff_cloud_reasoning_effort = runtime_cfg.get("cloud_reasoning_effort") or "medium"
        eff_cloud_thinking_budget = runtime_cfg.get("cloud_thinking_budget")

        should_use_gemini = effective_provider == "gemini" or (
            effective_provider is None
            and effective_auto_parse_mode in ("auto_ollama_fallback_api", "auto_api_only")
            and effective_api_provider == "gemini"
        )
        should_use_openai = effective_provider == "openai" or (
            effective_provider is None
            and effective_auto_parse_mode in ("auto_ollama_fallback_api", "auto_api_only")
            and effective_api_provider == "openai"
        )
        should_use_openrouter = effective_provider == "openrouter" or (
            effective_provider is None
            and effective_auto_parse_mode in ("auto_ollama_fallback_api", "auto_api_only")
            and effective_api_provider == "openrouter"
        )

        cloud_error_detail: str | None = None

        if should_use_gemini:
            target_api_model = model or effective_api_model
            if not target_api_model:
                cloud_error_detail = (
                    "Model Gemini (api_model) nie został skonfigurowany w bazie danych."
                )
                logger.warning(cloud_error_detail)
                if effective_provider == "gemini" or effective_auto_parse_mode == "auto_api_only":
                    raise RuntimeError(cloud_error_detail)
            elif not has_valid_gemini:
                cloud_error_detail = (
                    "Brak skonfigurowanego lub poprawny klucz GEMINI_API_KEY w pliku .env."
                )
                logger.warning(cloud_error_detail)
                if effective_provider == "gemini" or effective_auto_parse_mode == "auto_api_only":
                    raise RuntimeError(cloud_error_detail)
            else:
                try:
                    litellm_model = (
                        target_api_model
                        if target_api_model.startswith("gemini/")
                        else f"gemini/{target_api_model}"
                    )
                    default_cloud_cap = (
                        32768 if (eff_cloud_enable_thinking or task == "cv_generation") else 16384
                    )
                    eff_cloud_max_tokens = max_tokens or min(
                        eff_cloud_context_window, default_cloud_cap
                    )
                    is_gemini_3_plus = bool(re.search(r"gemini-[3-9]", litellm_model.lower()))
                    is_gemini_reasoning_model = bool(
                        re.search(r"gemini-(?:2\.5|[3-9])", litellm_model.lower())
                    )
                    if is_gemini_reasoning_model:
                        # Reasoning tokens share max_tokens on Gemini 2.5+/3+/4;
                        # floor prevents empty content and higher cap prevents truncation.
                        max_cap = min(eff_cloud_context_window, 65536)
                        eff_cloud_max_tokens = min(max(eff_cloud_max_tokens, 4096), max_cap)
                    gemini_kwargs: dict[str, Any] = {}
                    if eff_cloud_enable_thinking:
                        gemini_kwargs["reasoning_effort"] = eff_cloud_reasoning_effort
                        if (
                            not is_gemini_3_plus
                            and eff_cloud_thinking_budget is not None
                            and eff_cloud_thinking_budget > 0
                        ):
                            gemini_kwargs["thinking_budget"] = eff_cloud_thinking_budget

                    effective_temperature: float | None = None if is_gemini_3_plus else temperature

                    return await self._call_litellm_json(
                        litellm_model=litellm_model,
                        api_key=gemini_key or "",
                        system_prompt=system_prompt,
                        user_prompt=user_prompt,
                        max_tokens=eff_cloud_max_tokens,
                        timeout=cloud_timeout,
                        temperature=effective_temperature,
                        response_schema=response_schema,
                        extra_kwargs=gemini_kwargs,
                        attachments=attachments,
                    )
                except Exception as err:
                    cloud_error_detail = (
                        f"Błąd wykonania zapytania do Gemini ({target_api_model}): {err}"
                    )
                    logger.warning("Cloud Gemini LLM API call failed: %s", err)

        elif should_use_openai:
            target_api_model = model or effective_api_model
            if not target_api_model:
                cloud_error_detail = (
                    "Model OpenAI (api_model) nie został skonfigurowany w bazie danych."
                )
                logger.warning(cloud_error_detail)
                if effective_provider == "openai" or effective_auto_parse_mode == "auto_api_only":
                    raise RuntimeError(cloud_error_detail)
            elif not has_valid_openai:
                cloud_error_detail = (
                    "Brak skonfigurowanego lub poprawny klucz OPENAI_API_KEY w pliku .env."
                )
                logger.warning(cloud_error_detail)
                if effective_provider == "openai" or effective_auto_parse_mode == "auto_api_only":
                    raise RuntimeError(cloud_error_detail)
            else:
                try:
                    openai_kwargs: dict[str, Any] = {}
                    if eff_cloud_enable_thinking and any(
                        m in target_api_model.lower() for m in ("o1", "o3", "reasoning")
                    ):
                        openai_kwargs["reasoning_effort"] = eff_cloud_reasoning_effort

                    default_openai_cap = (
                        32768 if (eff_cloud_enable_thinking or task == "cv_generation") else 16384
                    )
                    eff_cloud_max_tokens = max_tokens or min(
                        eff_cloud_context_window, default_openai_cap
                    )
                    return await self._call_litellm_json(
                        litellm_model=target_api_model,
                        api_key=openai_key or "",
                        system_prompt=system_prompt,
                        user_prompt=user_prompt,
                        max_tokens=eff_cloud_max_tokens,
                        timeout=cloud_timeout,
                        temperature=temperature,
                        response_schema=response_schema,
                        extra_kwargs=openai_kwargs,
                        attachments=attachments,
                    )
                except Exception as err:
                    cloud_error_detail = (
                        f"Błąd wykonania zapytania do OpenAI ({target_api_model}): {err}"
                    )
                    logger.warning("Cloud OpenAI LLM API call failed: %s", err)

        elif should_use_openrouter:
            target_api_model = model or effective_api_model
            if not target_api_model:
                cloud_error_detail = (
                    "Model OpenRouter (api_model) nie został skonfigurowany w bazie danych."
                )
                logger.warning(cloud_error_detail)
                if (
                    effective_provider == "openrouter"
                    or effective_auto_parse_mode == "auto_api_only"
                ):
                    raise RuntimeError(cloud_error_detail)
            elif not has_valid_openrouter:
                cloud_error_detail = (
                    "Brak skonfigurowanego lub poprawny klucz OPENROUTER_API_KEY w pliku .env."
                )
                logger.warning(cloud_error_detail)
                if (
                    effective_provider == "openrouter"
                    or effective_auto_parse_mode == "auto_api_only"
                ):
                    raise RuntimeError(cloud_error_detail)
            else:
                try:
                    litellm_model = (
                        target_api_model
                        if target_api_model.startswith("openrouter/")
                        else f"openrouter/{target_api_model}"
                    )
                    openrouter_kwargs: dict[str, Any] = {
                        "extra_headers": {"X-Title": "KandidFlow"},
                    }
                    default_openrouter_cap = (
                        32768 if (eff_cloud_enable_thinking or task == "cv_generation") else 16384
                    )
                    eff_cloud_max_tokens = max_tokens or min(
                        eff_cloud_context_window, default_openrouter_cap
                    )
                    if eff_cloud_enable_thinking:
                        openrouter_kwargs["reasoning_effort"] = eff_cloud_reasoning_effort
                        eff_cloud_max_tokens = min(
                            max(eff_cloud_max_tokens, 4096), eff_cloud_context_window
                        )
                    return await self._call_litellm_json(
                        litellm_model=litellm_model,
                        api_key=openrouter_key or "",
                        system_prompt=system_prompt,
                        user_prompt=user_prompt,
                        max_tokens=eff_cloud_max_tokens,
                        timeout=cloud_timeout,
                        temperature=temperature,
                        response_schema=response_schema,
                        extra_kwargs=openrouter_kwargs,
                        attachments=attachments,
                    )
                except Exception as err:
                    cloud_error_detail = (
                        f"Błąd wykonania zapytania do OpenRouter ({target_api_model}): {err}"
                    )
                    logger.warning("Cloud OpenRouter LLM API call failed: %s", err)

        # 3. Return fallback data if provided, or raise error if strict AI parsing was requested
        if fallback_data is not None:
            logger.info("Using baseline fallback schema")
            return fallback_data

        errors: list[str] = []
        if local_error_detail:
            ollama_name = model or effective_ollama_model or "brak modelu"
            errors.append(f"Silnik lokalny (Ollama: {ollama_name}): {local_error_detail}")
        if cloud_error_detail:
            cloud_name = model or effective_api_model or "brak modelu"
            provider_label = (
                effective_api_provider.upper() if effective_api_provider else "Cloud API"
            )
            errors.append(f"Silnik chmurowy ({provider_label}: {cloud_name}): {cloud_error_detail}")

        if errors:
            raise RuntimeError(
                "Niepowodzenie przetwarzania przez model AI. Szczegóły błędów:\n - "
                + "\n - ".join(errors)
            )

        target_name = model or effective_ollama_model or effective_api_model or "brak modelu"
        raise RuntimeError(
            f"Nie udało się połączyć z żadnym skonfigurowanym modelem AI ({target_name}). "
            "Sprawdź konfigurację Ollama w panelu ustawień oraz klucze API w pliku .env."
        )

    async def generate_follow_up(
        self,
        role_title: str,
        company_name: str,
        applied_at_str: str | None,
        tone: str = "polite_inquiry",
        platform: str = "linkedin",
        custom_notes: str | None = None,
    ) -> dict[str, Any]:
        """Generate a tailored recruitment follow-up message using LLM with fallback template."""
        from datetime import datetime

        tones_desc = {
            "polite_inquiry": "uprzejmy, wyważony i profesjonalny",
            "enthusiastic": "entuzjastyczny, zmotywowany i podkreślający dopasowanie do roli",
            "short_checkin": "bardzo zwięzły, konkretny check-in (2-3 zdania)",
        }
        tone_instruction = tones_desc.get(tone, "uprzejmy i profesjonalny")

        system_prompt = (
            "Jesteś profesjonalnym asystentem kariery IT w aplikacji KandidFlow. "
            "Twoim celem jest przygotowanie naturalnie brzmiącej wiadomości follow-up "
            "(przypomnienia o wysłanej aplikacji) do rekrutera lub hiring managera. "
            "Wiadomość musi brzmieć autentycznie, szanować czas odbiorcy i nie być nachalna.\n\n"
            "Zwróć odpowiedź WYŁĄCZNIE jako poprawny obiekt JSON o schemacie:\n"
            "{\n"
            '  "subject": "Temat wiadomości (dla e-mail; null jeśli platforma to linkedin)",\n'
            '  "content": "Pełna treść wiadomości gotowa do wysłania"\n'
            "}"
        )

        contact_channel = "Wiadomość LinkedIn" if platform == "linkedin" else "Wiadomość e-mail"
        user_prompt = (
            f"Stanowisko: {role_title}\n"
            f"Firma: {company_name}\n"
            f"Data aplikacji: {applied_at_str or 'kilka dni temu'}\n"
            f"Platforma kontaktu: {contact_channel}\n"
            f"Styl/Ton: {tone_instruction}\n"
        )
        if custom_notes:
            user_prompt += f"Dodatkowe wskazówki od kandydata: {custom_notes}\n"

        # Fallback template in case LLM is unavailable
        fallback_subject = (
            f"Pytanie o status aplikacji – {role_title}" if platform == "email" else None
        )
        if platform == "linkedin":
            if tone == "short_checkin":
                fallback_content = (
                    f"Dzień dobry, nawiązując krótko do mojej aplikacji na stanowisko {role_title} "
                    f"w firmie {company_name} – chciałem zapytać, czy rekrutacja jest w toku. "
                    "Pozdrawiam serdecznie!"
                )
            else:
                fallback_content = (
                    f"Dzień dobry! Zwracam się z uprzejmym zapytaniem o status mojej aplikacji "
                    f"na stanowisko {role_title} w firmie {company_name}. Nadal jestem bardzo "
                    "zainteresowany współpracą i z chęcią odpowiem na wszelkie dodatkowe pytania. "
                    "Pozdrawiam serdecznie!"
                )
        else:
            fallback_content = (
                f"Szanowni Państwo,\n\n"
                f"Zwracam się z uprzejmym pytaniem o status procesu rekrutacyjnego na stanowisko "
                f"{role_title} w firmie {company_name}, na które aplikowałem "
                f"{applied_at_str or 'w ostatnim czasie'}.\n\n"
                "Nadal jestem bardzo zainteresowany dołączeniem do Państwa zespołu i realizacją "
                "projektów w Państwa strukturach. Będę wdzięczny za krótką informację o "
                "kolejnych krokach w procesie rekrutacji.\n\n"
                "Z poważaniem,\n[Twoje Imię i Nazwisko]"
            )

        fallback_data = {
            "subject": fallback_subject,
            "content": fallback_content,
        }

        try:
            res = await self.generate_json(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                fallback_data=fallback_data,
                timeout=45.0,
            )
            return {
                "subject": res.get("subject") if platform == "email" else None,
                "content": res.get("content") or fallback_content,
                "generated_at": datetime.now(UTC),
            }
        except Exception:
            return {
                "subject": fallback_subject,
                "content": fallback_content,
                "generated_at": datetime.now(UTC),
            }


llm_client = LLMClient()
