"""Domain rules, state transitions, and job-event synchronization service."""

from datetime import date, datetime
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_app_today
from app.models.event import RecruitmentEvent
from app.models.job import JobOffer

PRE_APP_STATUSES = {"inbox", "parsing", "failed_parsing", "ready"}
INTERVIEW_EVENT_TYPES = {
    "hr_screening",
    "technical_interview",
    "manager_interview",
    "task_deadline",
}

__all__ = [
    "INTERVIEW_EVENT_TYPES",
    "PRE_APP_STATUSES",
    "get_app_today",
    "on_event_created",
    "on_event_deleted",
    "on_event_updated",
    "sync_batch_applied_events",
    "sync_job_application_event",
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


async def _get_latest_remaining_application_event(
    session: AsyncSession,
    job_offer_id: UUID,
    exclude_event_id: UUID,
) -> RecruitmentEvent | None:
    """Fetch the most recent application_submitted event for a job, excluding one event."""
    stmt = (
        select(RecruitmentEvent)
        .where(
            RecruitmentEvent.job_offer_id == job_offer_id,
            RecruitmentEvent.id != exclude_event_id,
            RecruitmentEvent.event_type == "application_submitted",
        )
        .order_by(RecruitmentEvent.scheduled_at.desc())
        .limit(1)
    )
    res = await session.execute(stmt)
    return res.scalars().first()


async def sync_job_application_event(
    session: AsyncSession,
    job: JobOffer,
    applied_at_explicitly_cleared: bool = False,
) -> None:
    """Synchronize the application_submitted timeline event with job.applied_at."""
    if job.applied_at is not None:
        stmt_ev = (
            select(RecruitmentEvent)
            .where(
                RecruitmentEvent.job_offer_id == job.id,
                RecruitmentEvent.event_type == "application_submitted",
            )
            .order_by(RecruitmentEvent.scheduled_at.desc())
            .limit(1)
        )
        res_ev = await session.execute(stmt_ev)
        app_event = res_ev.scalars().first()
        if app_event:
            app_event.scheduled_at = job.applied_at
        else:
            session.add(
                RecruitmentEvent(
                    job_offer_id=job.id,
                    event_type="application_submitted",
                    title="Wysłano aplikację",
                    scheduled_at=job.applied_at,
                    duration_minutes=0,
                    is_completed=True,
                )
            )
    elif applied_at_explicitly_cleared:
        stmt_del = delete(RecruitmentEvent).where(
            RecruitmentEvent.job_offer_id == job.id,
            RecruitmentEvent.event_type == "application_submitted",
        )
        await session.execute(stmt_del)


async def sync_batch_applied_events(
    session: AsyncSession,
    job_ids: list[UUID],
) -> None:
    """Ensure every batch-applied job with applied_at has an application_submitted event."""
    if not job_ids:
        return

    jobs_res = await session.execute(
        select(JobOffer)
        .where(
            JobOffer.id.in_(job_ids),
            JobOffer.applied_at.is_not(None),
        )
        .execution_options(populate_existing=True)
    )
    jobs = list(jobs_res.scalars().all())
    if not jobs:
        return

    existing_res = await session.execute(
        select(RecruitmentEvent.job_offer_id)
        .where(
            RecruitmentEvent.job_offer_id.in_([job.id for job in jobs]),
            RecruitmentEvent.event_type == "application_submitted",
        )
        .distinct()
    )
    existing_job_ids = set(existing_res.scalars().all())

    for job in jobs:
        if job.id not in existing_job_ids and job.applied_at is not None:
            session.add(
                RecruitmentEvent(
                    job_offer_id=job.id,
                    event_type="application_submitted",
                    title="Wysłano aplikację",
                    scheduled_at=job.applied_at,
                    duration_minutes=0,
                    is_completed=True,
                )
            )


async def on_event_created(
    session: AsyncSession,
    job: JobOffer,
    event: RecruitmentEvent,
) -> bool:
    """Apply bidirectional sync and status progression after creating an event.

    Returns True if job.status changed.
    """
    prev_status = job.status
    if event.event_type == "application_submitted":
        job.applied_at = event.scheduled_at
        if job.status in ("inbox", "ready"):
            job.status = "applied"
    elif event.event_type in INTERVIEW_EVENT_TYPES:
        if job.status == "applied":
            job.status = "interview"
    elif event.event_type == "offer_received":
        if job.status in ("applied", "interview"):
            job.status = "offer"
    return job.status != prev_status


async def on_event_updated(
    session: AsyncSession,
    event: RecruitmentEvent,
    prev_event_type: str,
    update_fields: set[str],
) -> JobOffer | None:
    """Apply bidirectional sync and status progression after updating an event.

    Returns the parent JobOffer if its status changed, otherwise None.
    """
    type_changed = "event_type" in update_fields and event.event_type != prev_event_type
    needs_sync = (
        type_changed
        or prev_event_type == "application_submitted"
        or event.event_type == "application_submitted"
    )
    if not needs_sync:
        return None

    stmt_job = select(JobOffer).where(JobOffer.id == event.job_offer_id)
    res_job = await session.execute(stmt_job)
    job = res_job.scalar_one_or_none()
    if not job:
        return None

    prev_status = job.status

    if type_changed and prev_event_type == "application_submitted":
        other_event = await _get_latest_remaining_application_event(
            session,
            job.id,
            event.id,
        )
        job.applied_at = other_event.scheduled_at if other_event else None

    if event.event_type == "application_submitted":
        if type_changed or "scheduled_at" in update_fields:
            job.applied_at = event.scheduled_at
        if type_changed and job.status in ("inbox", "ready"):
            job.status = "applied"
    elif type_changed and event.event_type in INTERVIEW_EVENT_TYPES:
        if job.status == "applied":
            job.status = "interview"
    elif type_changed and event.event_type == "offer_received":
        if job.status in ("applied", "interview"):
            job.status = "offer"

    return job if job.status != prev_status else None


async def on_event_deleted(
    session: AsyncSession,
    job_offer_id: UUID,
    deleted_event_id: UUID,
    was_application_event: bool,
) -> None:
    """Recompute job.applied_at when an application_submitted event is deleted."""
    if not was_application_event:
        return

    other_event = await _get_latest_remaining_application_event(
        session,
        job_offer_id,
        deleted_event_id,
    )
    stmt_job = select(JobOffer).where(JobOffer.id == job_offer_id)
    res_job = await session.execute(stmt_job)
    job = res_job.scalar_one_or_none()
    if job:
        job.applied_at = other_event.scheduled_at if other_event else None
