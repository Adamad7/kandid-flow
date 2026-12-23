"""Recruitment Events and Interview Stages API endpoints."""

import logging
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db_session
from app.models.event import RecruitmentEvent
from app.models.job import JobOffer
from app.schemas.event import (
    EventType,
    RecruitmentEventCreate,
    RecruitmentEventRead,
    RecruitmentEventUpdate,
)
from app.schemas.realtime import RealtimeEventPayload
from app.services.events_broadcaster import events_broadcaster
from app.services.job_state_service import on_event_created

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/events", tags=["Events"])


def _to_event_read(event: RecruitmentEvent, job: JobOffer | None = None) -> RecruitmentEventRead:
    """Convert RecruitmentEvent ORM model to DTO with job offer context."""
    parent_job = job if job is not None else event.job_offer
    dto = RecruitmentEventRead.model_validate(event)
    if parent_job is not None:
        dto.company_name = parent_job.company_name
        dto.role_title = parent_job.role_title
    return dto


@router.get(
    "",
    response_model=list[RecruitmentEventRead],
    summary="List recruitment events and scheduled stages",
)
async def list_events(
    job_offer_id: UUID | None = Query(
        default=None, description="Filter events for specific job offer"
    ),
    event_type: EventType | None = Query(default=None, description="Filter by event type"),
    is_completed: bool | None = Query(default=None, description="Filter by completion status"),
    upcoming_only: bool = Query(
        default=False, description="Filter only upcoming events from now onwards"
    ),
    active_jobs_only: bool = Query(
        default=False, description="Exclude events for archived/rejected jobs"
    ),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db_session),
) -> list[RecruitmentEventRead]:
    """Retrieve recruitment pipeline events (interviews, tasks, other)."""
    stmt = (
        select(RecruitmentEvent)
        .options(
            selectinload(RecruitmentEvent.job_offer).load_only(
                JobOffer.id,
                JobOffer.company_name,
                JobOffer.role_title,
                JobOffer.status,
            )
        )
        .order_by(RecruitmentEvent.scheduled_at.asc())
    )

    if active_jobs_only:
        stmt = stmt.join(JobOffer, RecruitmentEvent.job_offer_id == JobOffer.id).where(
            JobOffer.status.not_in(["archived", "rejected"])
        )
    if job_offer_id:
        stmt = stmt.where(RecruitmentEvent.job_offer_id == job_offer_id)
    if event_type:
        stmt = stmt.where(RecruitmentEvent.event_type == event_type)
    if is_completed is not None:
        stmt = stmt.where(RecruitmentEvent.is_completed == is_completed)
    if upcoming_only:
        now = datetime.now(UTC)
        stmt = stmt.where(RecruitmentEvent.scheduled_at >= now)

    stmt = stmt.offset(offset).limit(limit)
    result = await db.execute(stmt)
    records = result.scalars().all()
    return [_to_event_read(r) for r in records]


@router.post(
    "",
    response_model=RecruitmentEventRead,
    status_code=status.HTTP_201_CREATED,
    summary="Schedule a new recruitment event",
)
async def create_event(
    payload: RecruitmentEventCreate,
    db: AsyncSession = Depends(get_db_session),
) -> RecruitmentEventRead:
    """Schedule a new recruitment stage tied to a valid job offer."""
    stmt_job = select(JobOffer).where(JobOffer.id == payload.job_offer_id)
    res_job = await db.execute(stmt_job)
    job = res_job.scalar_one_or_none()
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Associated job offer '{payload.job_offer_id}' not found",
        )

    event = RecruitmentEvent(
        job_offer_id=payload.job_offer_id,
        event_type=payload.event_type,
        title=payload.title,
        scheduled_at=payload.scheduled_at,
        location_or_link=payload.location_or_link,
        interviewers=payload.interviewers,
        notes=payload.notes,
        is_completed=payload.is_completed,
    )

    db.add(event)
    on_event_created(job, event)
    await db.commit()
    await db.refresh(event)

    logger.info(
        "Created recruitment event '%s' (%s) for job %s",
        event.title,
        event.id,
        event.job_offer_id,
    )
    await events_broadcaster.broadcast(
        "job_updated",
        RealtimeEventPayload(
            job_id=job.id,
            role_title=job.role_title,
            company_name=job.company_name,
            status=job.status,
            message=f"Zaplanowano zdarzenie: {event.title}",
        ),
    )
    return _to_event_read(event, job)


@router.get(
    "/{event_id}",
    response_model=RecruitmentEventRead,
    summary="Get single recruitment event by ID",
)
async def get_event_by_id(
    event_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> RecruitmentEventRead:
    """Fetch details of a specific recruitment event."""
    stmt = (
        select(RecruitmentEvent)
        .options(selectinload(RecruitmentEvent.job_offer))
        .where(RecruitmentEvent.id == event_id)
    )
    result = await db.execute(stmt)
    event = result.scalar_one_or_none()

    if not event:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Recruitment event with ID '{event_id}' not found",
        )

    return _to_event_read(event)


@router.patch(
    "/{event_id}",
    response_model=RecruitmentEventRead,
    summary="Update a recruitment event",
)
async def update_event(
    event_id: UUID,
    update_data: RecruitmentEventUpdate,
    db: AsyncSession = Depends(get_db_session),
) -> RecruitmentEventRead:
    """Update details or completion flag of a scheduled recruitment event."""
    stmt = (
        select(RecruitmentEvent)
        .options(selectinload(RecruitmentEvent.job_offer))
        .where(RecruitmentEvent.id == event_id)
    )
    result = await db.execute(stmt)
    event = result.scalar_one_or_none()

    if not event:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Recruitment event with ID '{event_id}' not found",
        )

    update_dict = update_data.model_dump(exclude_unset=True)
    for field, value in update_dict.items():
        setattr(event, field, value)

    job = event.job_offer
    await db.commit()
    await db.refresh(event)

    await events_broadcaster.broadcast(
        "job_updated",
        RealtimeEventPayload(
            job_id=event.job_offer_id,
            role_title=job.role_title if job else None,
            company_name=job.company_name if job else None,
            status=job.status if job else None,
            message=f"Zaktualizowano zdarzenie: {event.title}",
        ),
    )
    return _to_event_read(event, job)


@router.delete(
    "/{event_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a recruitment event",
)
async def delete_event(
    event_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> None:
    """Delete a recruitment event."""
    stmt = (
        select(RecruitmentEvent)
        .options(selectinload(RecruitmentEvent.job_offer))
        .where(RecruitmentEvent.id == event_id)
    )
    result = await db.execute(stmt)
    event = result.scalar_one_or_none()

    if not event:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Recruitment event with ID '{event_id}' not found",
        )

    deleted_job_id = event.job_offer_id
    job = event.job_offer
    role_title = job.role_title if job else None
    company_name = job.company_name if job else None
    job_status = job.status if job else None

    await db.delete(event)
    await db.commit()
    logger.info("Deleted recruitment event %s", event_id)
    await events_broadcaster.broadcast(
        "job_updated",
        RealtimeEventPayload(
            job_id=deleted_job_id,
            role_title=role_title,
            company_name=company_name,
            status=job_status,
            message="Usunięto zdarzenie rekrutacyjne",
        ),
    )
