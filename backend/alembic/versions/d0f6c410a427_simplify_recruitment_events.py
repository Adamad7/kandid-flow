"""simplify_recruitment_events

Revision ID: d0f6c410a427
Revises: e7f1c3a8b2d4
Create Date: 2026-12-22 18:08:58.568892

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd0f6c410a427'
down_revision: Union[str, Sequence[str], None] = 'e7f1c3a8b2d4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema and migrate recruitment_events to 3-type model."""
    # 1. Backfill job_offers.applied_at from application_submitted events if missing
    op.execute(
        """
        UPDATE job_offers j
        SET applied_at = sub.latest_applied_at
        FROM (
            SELECT job_offer_id, MAX(scheduled_at) AS latest_applied_at
            FROM recruitment_events
            WHERE event_type = 'application_submitted'
            GROUP BY job_offer_id
        ) sub
        WHERE j.id = sub.job_offer_id
          AND j.applied_at IS NULL
        """
    )

    # 2. Remove redundant application_submitted events
    op.execute("DELETE FROM recruitment_events WHERE event_type = 'application_submitted'")

    # 3. Map legacy event types to the 3 minimal types
    op.execute(
        """
        UPDATE recruitment_events
        SET event_type = CASE
            WHEN event_type IN ('hr_screening', 'technical_interview', 'manager_interview')
                THEN 'interview'
            WHEN event_type = 'task_deadline'
                THEN 'task_deadline'
            ELSE 'other'
        END
        """
    )

    # 4. Enforce valid event_type values at DB level and drop duration_minutes
    op.create_check_constraint(
        "ck_recruitment_events_type_valid",
        "recruitment_events",
        "event_type IN ('interview', 'task_deadline', 'other')",
    )
    op.drop_column("recruitment_events", "duration_minutes")

    # 5. Decouple job_attachments from recruitment_events
    op.drop_index(op.f("ix_job_attachments_event_id"), table_name="job_attachments")
    op.drop_constraint(
        op.f("job_attachments_event_id_fkey"),
        "job_attachments",
        type_="foreignkey",
    )
    op.drop_column("job_attachments", "event_id")


def downgrade() -> None:
    """Revert schema changes."""
    op.add_column(
        "job_attachments",
        sa.Column("event_id", sa.UUID(), autoincrement=False, nullable=True),
    )
    op.create_foreign_key(
        op.f("job_attachments_event_id_fkey"),
        "job_attachments",
        "recruitment_events",
        ["event_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        op.f("ix_job_attachments_event_id"),
        "job_attachments",
        ["event_id"],
        unique=False,
    )

    op.drop_constraint(
        "ck_recruitment_events_type_valid",
        "recruitment_events",
        type_="check",
    )
    op.add_column(
        "recruitment_events",
        sa.Column(
            "duration_minutes",
            sa.INTEGER(),
            server_default=sa.text("60"),
            autoincrement=False,
            nullable=False,
        ),
    )
    op.execute(
        """
        UPDATE recruitment_events
        SET event_type = 'technical_interview'
        WHERE event_type = 'interview'
        """
    )
