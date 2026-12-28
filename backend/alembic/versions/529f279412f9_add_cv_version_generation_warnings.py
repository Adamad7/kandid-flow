"""add_cv_version_generation_warnings

Revision ID: 529f279412f9
Revises: a7c4e9b2d1f0
Create Date: 2026-12-28 09:44:49.135980

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "529f279412f9"
down_revision: str | Sequence[str] | None = "a7c4e9b2d1f0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "cv_versions",
        sa.Column(
            "generation_warnings",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("cv_versions", "generation_warnings")
