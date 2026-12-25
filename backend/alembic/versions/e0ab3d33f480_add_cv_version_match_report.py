"""add_cv_version_match_report

Revision ID: e0ab3d33f480
Revises: 0987ff7c9855
Create Date: 2026-12-25 19:26:31.396488

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "e0ab3d33f480"
down_revision: Union[str, Sequence[str], None] = "0987ff7c9855"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "cv_versions",
        sa.Column("match_report", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("cv_versions", "match_report")
