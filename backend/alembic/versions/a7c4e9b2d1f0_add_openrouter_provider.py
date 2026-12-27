"""add_openrouter_provider

Revision ID: a7c4e9b2d1f0
Revises: 399d3dcea565
Create Date: 2026-12-27 18:50:00.000000

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a7c4e9b2d1f0"
down_revision: str | Sequence[str] | None = "399d3dcea565"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Allow openrouter as a valid AI model provider."""
    op.drop_constraint("ck_ai_models_provider", "ai_models", type_="check")
    op.create_check_constraint(
        "ck_ai_models_provider",
        "ai_models",
        "provider IN ('ollama', 'gemini', 'openai', 'openrouter')",
    )


def downgrade() -> None:
    """Revert ai_models provider check constraint to ollama, gemini, openai."""
    op.drop_constraint("ck_ai_models_provider", "ai_models", type_="check")
    op.create_check_constraint(
        "ck_ai_models_provider",
        "ai_models",
        "provider IN ('ollama', 'gemini', 'openai')",
    )
