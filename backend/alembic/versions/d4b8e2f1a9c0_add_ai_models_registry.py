"""add_ai_models_registry

Revision ID: d4b8e2f1a9c0
Revises: c3a7e9b12d4f
Create Date: 2026-12-13 20:45:00.000000

"""

import json
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d4b8e2f1a9c0"
down_revision: str | Sequence[str] | None = "c3a7e9b12d4f"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TASK_KEYS = ("job_parsing", "cv_generation", "cv_refinement", "knowledge_base_parsing")


def upgrade() -> None:
    """Create ai_models registry table and migrate existing task model configs."""
    op.create_table(
        "ai_models",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("provider", sa.String(length=50), nullable=False),
        sa.Column("model_id", sa.String(length=150), nullable=False),
        sa.Column("base_url", sa.Text(), nullable=True),
        sa.Column("context_window", sa.Integer(), server_default=sa.text("32768"), nullable=False),
        sa.Column("enable_thinking", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column(
            "reasoning_effort",
            sa.String(length=20),
            server_default=sa.text("'medium'"),
            nullable=False,
        ),
        sa.Column("thinking_budget", sa.Integer(), nullable=True),
        sa.Column("is_verified", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("verification_message", sa.Text(), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("kind IN ('local', 'cloud')", name="ck_ai_models_kind"),
        sa.CheckConstraint(
            "provider IN ('ollama', 'gemini', 'openai')",
            name="ck_ai_models_provider",
        ),
        sa.CheckConstraint(
            "reasoning_effort IN ('low', 'medium', 'high')",
            name="ck_ai_models_reasoning_effort",
        ),
        sa.CheckConstraint("context_window >= 2048", name="ck_ai_models_context_window"),
        sa.PrimaryKeyConstraint("id"),
    )

    # Data migration: convert existing AppSettings.tasks_config models into ai_models rows
    conn = op.get_bind()
    row = conn.execute(
        sa.text("SELECT id, tasks_config FROM app_settings WHERE id = 1")
    ).fetchone()
    if not row:
        return

    raw_tasks = row[1]
    if isinstance(raw_tasks, str):
        try:
            raw_tasks = json.loads(raw_tasks)
        except Exception:
            raw_tasks = {}

    if not isinstance(raw_tasks, dict) or not raw_tasks:
        return

    ai_models_table = sa.table(
        "ai_models",
        sa.column("id", postgresql.UUID(as_uuid=True)),
        sa.column("name", sa.String()),
        sa.column("kind", sa.String()),
        sa.column("provider", sa.String()),
        sa.column("model_id", sa.String()),
        sa.column("base_url", sa.Text()),
        sa.column("context_window", sa.Integer()),
        sa.column("enable_thinking", sa.Boolean()),
        sa.column("reasoning_effort", sa.String()),
        sa.column("thinking_budget", sa.Integer()),
        sa.column("is_verified", sa.Boolean()),
        sa.column("verification_message", sa.Text()),
        sa.column("verified_at", sa.DateTime(timezone=True)),
    )

    dedup_map: dict[tuple[Any, ...], dict[str, Any]] = {}
    ordered_records: list[dict[str, Any]] = []
    updated_tasks = dict(raw_tasks)
    now_utc = datetime.now(UTC)

    def _register_model(
        *,
        kind: str,
        provider: str,
        model_id: str,
        context_window: int,
        enable_thinking: bool,
        reasoning_effort: str,
        thinking_budget: int | None,
        is_verified: bool,
        verification_message: str | None,
    ) -> str:
        clean_id = model_id.strip()[:150]
        effort = reasoning_effort if reasoning_effort in ("low", "medium", "high") else "medium"
        ctx = max(2048, int(context_window or 32768))
        key = (
            kind,
            provider,
            clean_id,
            ctx,
            bool(enable_thinking),
            effort,
            thinking_budget,
        )
        if key in dedup_map:
            existing = dedup_map[key]
            if is_verified and not existing["is_verified"]:
                existing["is_verified"] = True
                existing["verification_message"] = verification_message
                existing["verified_at"] = now_utc
            return str(existing["id"])

        new_uuid = uuid.uuid4()
        rec = {
            "id": new_uuid,
            "name": clean_id[:100],
            "kind": kind,
            "provider": provider,
            "model_id": clean_id,
            "base_url": None,
            "context_window": ctx,
            "enable_thinking": bool(enable_thinking),
            "reasoning_effort": effort,
            "thinking_budget": thinking_budget,
            "is_verified": bool(is_verified),
            "verification_message": verification_message,
            "verified_at": now_utc if is_verified else None,
        }
        dedup_map[key] = rec
        ordered_records.append(rec)
        return str(new_uuid)

    for task_key in _TASK_KEYS:
        task_cfg = updated_tasks.get(task_key)
        if not isinstance(task_cfg, dict):
            continue
        task_copy = dict(task_cfg)
        routing = task_copy.get("routing_mode", "fallback")
        loc_cfg = task_copy.get("local_model")
        cld_cfg = task_copy.get("cloud_model")

        local_uuid: str | None = None
        cloud_uuid: str | None = None

        if routing in ("local", "fallback") and isinstance(loc_cfg, dict) and loc_cfg.get("model"):
            local_uuid = _register_model(
                kind="local",
                provider="ollama",
                model_id=str(loc_cfg["model"]),
                context_window=int(loc_cfg.get("context_window") or 32768),
                enable_thinking=bool(loc_cfg.get("enable_thinking", False)),
                reasoning_effort=str(loc_cfg.get("reasoning_effort") or "medium"),
                thinking_budget=loc_cfg.get("thinking_budget"),
                is_verified=bool(task_copy.get("local_test_passed", False)),
                verification_message=task_copy.get("local_test_message"),
            )

        if routing in ("cloud", "fallback") and isinstance(cld_cfg, dict) and cld_cfg.get("model"):
            raw_prov = str(cld_cfg.get("provider") or "gemini").lower()
            prov = raw_prov if raw_prov in ("gemini", "openai") else "gemini"
            cloud_uuid = _register_model(
                kind="cloud",
                provider=prov,
                model_id=str(cld_cfg["model"]),
                context_window=int(cld_cfg.get("context_window") or 32768),
                enable_thinking=bool(cld_cfg.get("enable_thinking", False)),
                reasoning_effort=str(cld_cfg.get("reasoning_effort") or "medium"),
                thinking_budget=cld_cfg.get("thinking_budget"),
                is_verified=bool(task_copy.get("cloud_test_passed", False)),
                verification_message=task_copy.get("cloud_test_message"),
            )

        if routing == "local":
            task_copy["primary_model_id"] = local_uuid
            task_copy["fallback_model_id"] = None
        elif routing == "cloud":
            task_copy["primary_model_id"] = cloud_uuid
            task_copy["fallback_model_id"] = None
        else:
            task_copy["primary_model_id"] = local_uuid or cloud_uuid
            task_copy["fallback_model_id"] = cloud_uuid if (local_uuid and cloud_uuid) else None

        updated_tasks[task_key] = task_copy

    if ordered_records:
        op.bulk_insert(ai_models_table, ordered_records)
        conn.execute(
            sa.text("UPDATE app_settings SET tasks_config = CAST(:cfg AS jsonb) WHERE id = 1"),
            {"cfg": json.dumps(updated_tasks)},
        )


def downgrade() -> None:
    """Drop ai_models registry table."""
    op.drop_table("ai_models")
