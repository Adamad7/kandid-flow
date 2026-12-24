"""add_cv_version_title

Revision ID: 0987ff7c9855
Revises: d0f6c410a427
Create Date: 2026-12-24 08:00:30.577678

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0987ff7c9855"
down_revision: Union[str, Sequence[str], None] = "d0f6c410a427"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("cv_versions", sa.Column("title", sa.String(length=200), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("cv_versions", "title")
