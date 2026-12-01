"""add_job_indexes_and_constraints

Revision ID: c3a7e9b12d4f
Revises: 0df5f0b34e61
Create Date: 2026-12-01 12:15:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c3a7e9b12d4f"
down_revision: str | Sequence[str] | None = "0df5f0b34e61"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_index(
        "ix_job_offers_status_created_at",
        "job_offers",
        ["status", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_job_offers_dedup_company_role",
        "job_offers",
        [
            sa.func.lower(sa.func.trim(sa.column("company_name"))),
            sa.func.lower(sa.func.trim(sa.column("role_title"))),
        ],
        unique=False,
    )
    op.create_index(
        "ix_job_offers_tags_gin",
        "job_offers",
        ["tags"],
        unique=False,
        postgresql_using="gin",
    )
    op.create_check_constraint(
        "ck_job_offers_rating_range",
        "job_offers",
        "rating >= 1 AND rating <= 5",
    )
    op.create_check_constraint(
        "ck_job_offers_status_valid",
        "job_offers",
        "status IN ('inbox', 'parsing', 'failed_parsing', 'ready', "
        "'applied', 'interview', 'rejected', 'offer', 'archived')",
    )
    op.create_index(
        "ix_recruitment_events_job_completed_sched",
        "recruitment_events",
        ["job_offer_id", "is_completed", "scheduled_at"],
        unique=False,
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(
        "ix_recruitment_events_job_completed_sched",
        table_name="recruitment_events",
    )
    op.drop_constraint("ck_job_offers_status_valid", "job_offers", type_="check")
    op.drop_constraint("ck_job_offers_rating_range", "job_offers", type_="check")
    op.drop_index("ix_job_offers_tags_gin", table_name="job_offers")
    op.drop_index("ix_job_offers_dedup_company_role", table_name="job_offers")
    op.drop_index("ix_job_offers_status_created_at", table_name="job_offers")
