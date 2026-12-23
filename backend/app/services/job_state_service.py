"""Domain rules, state transitions, and minimal job-event progression service."""

from datetime import date, datetime
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_app_today
from app.models.event import RecruitmentEvent
from app.models.job import JobOffer

PRE_APP_STATUSES = {"inbox", "parsing", "failed_parsing", "ready"}
INTERVIEW_EVENT_TYPES = {
    "interview",
    "task_deadline",
}

__all__ = [
    "INTERVIEW_EVENT_TYPES",
    "PRE_APP_STATUSES",
    "get_app_today",
    "on_event_created",
    "validate_batch_restore_deadlines",
    "validate_manual_status",
    "validate_restore_deadline",
]

_RESTORE_DEADLINE_ERROR_DETAIL = (
    "Nie można przywrócić oferty do etapu przygotowania (ready/inbox) po "
    "upływie terminu zgłoszeń, jeśli nie złożono aplikacji. Wybierz status "
    "'Zaaplikowano' lub dalszy."
)


def validate_manual_status(target_status: str) -> None:
    """Reject manual transitions into transient queue-managed status 'parsing'."""
    if target_status == "parsing":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Status 'parsing' jest zarządzany automatycznie przez kolejkę.",
        )


def validate_restore_deadline(
    current_status: str,
    target_status: str,
    application_deadline: date | None,
    applied_at: datetime | None,
) -> None:
    """Block restoring expired unapplied offers to pre-application statuses."""
    if current_status in ("archived", "rejected") and target_status in PRE_APP_STATUSES:
        today = get_app_today()
        if application_deadline is not None and application_deadline < today and applied_at is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=_RESTORE_DEADLINE_ERROR_DETAIL,
            )


async def validate_batch_restore_deadlines(
    session: AsyncSession,
    job_ids: list[UUID],
    target_status: str,
) -> None:
    """Block batch restoring expired unapplied offers to pre-application statuses."""
    if target_status not in PRE_APP_STATUSES or not job_ids:
        return
    today = get_app_today()
    check_stmt = select(JobOffer.id).where(
        JobOffer.id.in_(job_ids),
        JobOffer.status.in_(["archived", "rejected"]),
        JobOffer.application_deadline.is_not(None),
        JobOffer.application_deadline < today,
        JobOffer.applied_at.is_(None),
    )
    invalid_res = await session.execute(check_stmt)
    if list(invalid_res.scalars().all()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=_RESTORE_DEADLINE_ERROR_DETAIL,
        )


def on_event_created(job: JobOffer, event: RecruitmentEvent) -> bool:
    """Apply minimal forward status progression when a recruitment event is scheduled.

    Returns True if job.status changed.
    """
    if job.status == "applied" and event.event_type in INTERVIEW_EVENT_TYPES:
        job.status = "interview"
        return True
    return False
