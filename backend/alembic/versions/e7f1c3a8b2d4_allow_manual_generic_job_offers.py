"""allow_manual_generic_job_offers

Revision ID: e7f1c3a8b2d4
Revises: d4b8e2f1a9c0
Create Date: 2026-12-13 21:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e7f1c3a8b2d4"
down_revision: str | Sequence[str] | None = "d4b8e2f1a9c0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Allow nullable/non-unique generic source_url and add source_name column."""
    op.add_column("job_offers", sa.Column("source_name", sa.String(length=255), nullable=True))
    op.alter_column("job_offers", "source_url", existing_type=sa.Text(), nullable=True)
    op.execute("ALTER TABLE job_offers DROP CONSTRAINT IF EXISTS uq_job_offers_source_url")
    op.execute("ALTER TABLE job_offers DROP CONSTRAINT IF EXISTS job_offers_source_url_key")
    op.execute("DROP INDEX IF EXISTS uq_job_offers_portal_source_url")
    op.create_index(
        "uq_job_offers_portal_source_url",
        "job_offers",
        ["source_url"],
        unique=True,
        postgresql_where=sa.text("source_url IS NOT NULL AND source_portal <> 'generic'"),
    )


def downgrade() -> None:
    """Restore non-null globally unique source_url and drop source_name."""
    op.drop_index("uq_job_offers_portal_source_url", table_name="job_offers")
    op.execute(
        """
        UPDATE job_offers
        SET source_url = 'manual://' || id::text
        WHERE source_url IS NULL
        """
    )
    op.execute(
        """
        WITH ranked AS (
            SELECT
                id,
                source_url,
                ROW_NUMBER() OVER (PARTITION BY source_url ORDER BY created_at ASC, id ASC) AS rn
            FROM job_offers
        )
        UPDATE job_offers AS j
        SET source_url = j.source_url || '#dup-' || j.id::text
        FROM ranked AS r
        WHERE j.id = r.id AND r.rn > 1
        """
    )
    op.alter_column("job_offers", "source_url", existing_type=sa.Text(), nullable=False)
    op.create_unique_constraint("uq_job_offers_source_url", "job_offers", ["source_url"])
    op.drop_column("job_offers", "source_name")
