"""move_match_report_from_cv_to_job_offers

Revision ID: 399d3dcea565
Revises: e0ab3d33f480
Create Date: 2026-12-27 10:32:58.223360

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "399d3dcea565"
down_revision: str | Sequence[str] | None = "e0ab3d33f480"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_column("cv_versions", "match_report")
    op.add_column(
        "job_offers",
        sa.Column("match_report", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("job_offers", "match_report")
    op.add_column(
        "cv_versions",
        sa.Column(
            "match_report",
            postgresql.JSONB(astext_type=sa.Text()),
            autoincrement=False,
            nullable=True,
        ),
    )
