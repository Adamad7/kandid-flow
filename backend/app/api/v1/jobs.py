"""Job Offers API endpoints for Pipeline and Kanban tracking."""

import logging
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from app.database import get_db_session
from app.models.event import RecruitmentEvent
from app.models.job import JobOffer
from app.schemas.followup import (
    FollowUpGenerateRequest,
    FollowUpGenerateResponse,
)
from app.schemas.inbox import ExtractedJobPayload, ExtractorDiagnosticMetadata
from app.schemas.job import (
    JobBatchDelete,
    JobBatchResult,
    JobBatchStatusUpdate,
    JobLanguageType,
    JobOfferManualCreate,
    JobOfferRead,
    JobOfferSummaryRead,
    JobOfferUpdate,
    JobPortalType,
    JobStatusType,
    WorkModelType,
)
from app.schemas.realtime import RealtimeEventPayload
from app.services.attachment_service import AttachmentService
from app.services.events_broadcaster import events_broadcaster
from app.services.heuristic_job_parser import detect_contract_type, detect_language
from app.services.job_match_service import recalculate_job_match_report
from app.services.job_parser import canonicalize_url, job_parser_worker, reparse_job_by_id
from app.services.job_state_service import (
    validate_batch_restore_deadlines,
    validate_manual_status,
    validate_restore_deadline,
)
from app.services.llm_client import llm_client

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/jobs", tags=["Jobs"])


async def _get_next_interviews_batch(job_ids: list[UUID], db: AsyncSession) -> dict[UUID, datetime]:
    """Batch fetch the earliest upcoming uncompleted recruitment event per job offer."""
    if not job_ids:
        return {}
    now = datetime.now(UTC)
    stmt = (
        select(
            RecruitmentEvent.job_offer_id,
            func.min(RecruitmentEvent.scheduled_at).label("next_interview_at"),
        )
        .where(
            RecruitmentEvent.job_offer_id.in_(job_ids),
            RecruitmentEvent.is_completed.is_(False),
            RecruitmentEvent.scheduled_at >= now,
        )
        .group_by(RecruitmentEvent.job_offer_id)
    )
    result = await db.execute(stmt)
    return {row.job_offer_id: row.next_interview_at for row in result.all()}


async def _get_next_interview_for_job(job_id: UUID, db: AsyncSession) -> datetime | None:
    """Fetch the earliest upcoming uncompleted recruitment event for a single job offer."""
    interviews = await _get_next_interviews_batch([job_id], db)
    return interviews.get(job_id)


def _to_job_offer_summary_read(
    job: JobOffer, next_interview_at: datetime | None
) -> JobOfferSummaryRead:
    """Convert a JobOffer ORM instance to JobOfferSummaryRead with next_interview_at populated."""
    item = JobOfferSummaryRead.model_validate(job)
    item.next_interview_at = next_interview_at
    return item


def _to_job_offer_read(job: JobOffer, next_interview_at: datetime | None) -> JobOfferRead:
    """Convert a JobOffer ORM instance to JobOfferRead with next_interview_at populated."""
    item = JobOfferRead.model_validate(job)
    item.next_interview_at = next_interview_at
    return item


@router.get(
    "",
    response_model=list[JobOfferSummaryRead],
    summary="List job offers with optional pipeline filters",
)
async def list_jobs(
    status_filter: JobStatusType | None = Query(default=None, alias="status"),
    archived: bool = Query(default=False, description="Filtruj aktywne lub zarchiwizowane oferty"),
    work_model: WorkModelType | None = Query(default=None),
    source_portal: JobPortalType | None = Query(default=None),
    language: JobLanguageType | None = Query(default=None),
    salary_min: int | None = Query(default=None),
    salary_max: int | None = Query(default=None),
    tag: str | None = Query(default=None, description="Filter offers containing specific tag"),
    search: str | None = Query(default=None, description="Search term for company or role title"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db_session),
) -> list[JobOfferSummaryRead]:
    """Retrieve tracked job offers filtered by status, work model, or salary."""
    stmt = (
        select(JobOffer).options(defer(JobOffer.raw_payload)).order_by(JobOffer.created_at.desc())
    )

    if status_filter:
        stmt = stmt.where(JobOffer.status == status_filter)
    else:
        if archived:
            stmt = stmt.where(JobOffer.status.in_(["archived", "rejected"]))
        else:
            stmt = stmt.where(JobOffer.status.not_in(["archived", "rejected"]))
    if work_model:
        stmt = stmt.where(JobOffer.work_model == work_model)
    if source_portal:
        stmt = stmt.where(JobOffer.source_portal == source_portal)
    if language:
        stmt = stmt.where(JobOffer.language == language)
    if salary_min is not None:
        stmt = stmt.where(JobOffer.salary_min >= salary_min)
    if salary_max is not None:
        stmt = stmt.where(JobOffer.salary_max <= salary_max)
    if tag:
        stmt = stmt.where(JobOffer.tags.contains([tag]))
    if search:
        search_pattern = f"%{search}%"
        stmt = stmt.where(
            or_(
                JobOffer.company_name.ilike(search_pattern),
                JobOffer.role_title.ilike(search_pattern),
            )
        )

    stmt = stmt.offset(offset).limit(limit)
    result = await db.execute(stmt)
    records = result.scalars().all()
    job_ids = [rec.id for rec in records]
    next_interviews = await _get_next_interviews_batch(job_ids, db)
    return [_to_job_offer_summary_read(rec, next_interviews.get(rec.id)) for rec in records]


@router.post(
    "",
    response_model=JobOfferRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a manual job offer from outside supported portals",
)
async def create_manual_job(
    payload: JobOfferManualCreate,
    db: AsyncSession = Depends(get_db_session),
) -> JobOfferRead:
    """Create a generic job offer manually and enqueue it for AI parsing."""
    canonical_url = canonicalize_url(payload.source_url) if payload.source_url else None
    effective_currency = payload.salary_currency or "PLN"
    effective_period = payload.salary_period or "month"

    raw_payload_model = ExtractedJobPayload(
        source_url=canonical_url,
        source_portal="generic",
        source_name=payload.source_name,
        title=payload.role_title,
        company=payload.company_name,
        salary_min=payload.salary_min,
        salary_max=payload.salary_max,
        salary_currency=effective_currency,
        salary_period=effective_period,
        description_text=payload.description_text,
        rating=payload.rating,
        notes=payload.notes,
        custom_metadata=ExtractorDiagnosticMetadata(extra_info="manual_web_entry"),
    )
    raw_dict = raw_payload_model.model_dump(mode="json")

    detected_language = detect_language(payload.description_text, payload.role_title)
    detected_contract = detect_contract_type(None, None, payload.description_text)

    job_offer = JobOffer(
        source_url=canonical_url,
        source_portal="generic",
        source_name=payload.source_name,
        company_name=payload.company_name,
        role_title=payload.role_title,
        status="inbox",
        language=detected_language,
        contract_type=detected_contract,
        salary_min=payload.salary_min,
        salary_max=payload.salary_max,
        salary_currency=effective_currency,
        salary_period=effective_period,
        rating=payload.rating,
        raw_payload=raw_dict,
        notes=payload.notes,
    )

    db.add(job_offer)
    await db.commit()
    await db.refresh(job_offer)
    job_parser_worker.notify()

    logger.info("Created manual job offer %s (source_name=%s)", job_offer.id, payload.source_name)
    await events_broadcaster.broadcast(
        "job_created",
        RealtimeEventPayload(
            job_id=job_offer.id,
            role_title=job_offer.role_title,
            company_name=job_offer.company_name,
            status=job_offer.status,
            message="Nowa oferta została zarejestrowana",
        ),
    )
    return _to_job_offer_read(job_offer, None)


@router.get(
    "/tags",
    response_model=list[str],
    summary="Get all unique tags used across job offers",
)
async def list_job_tags(
    db: AsyncSession = Depends(get_db_session),
) -> list[str]:
    """Return distinct list of all tags currently in use."""
    stmt = select(func.unnest(JobOffer.tags)).distinct()
    result = await db.execute(stmt)
    tags = result.scalars().all()
    return sorted([t for t in tags if t])


@router.post(
    "/batch/status",
    response_model=JobBatchResult,
    summary="Batch update status for multiple job offers",
)
async def batch_update_job_status(
    payload: JobBatchStatusUpdate,
    db: AsyncSession = Depends(get_db_session),
) -> JobBatchResult:
    """Batch update pipeline status for specified job offer UUIDs."""
    validate_manual_status(payload.status)
    await validate_batch_restore_deadlines(db, payload.job_ids, payload.status)

    update_values = {"status": payload.status, "updated_at": func.now()}
    if payload.status == "applied":
        update_values["applied_at"] = func.coalesce(JobOffer.applied_at, func.now())

    stmt = (
        update(JobOffer)
        .where(JobOffer.id.in_(payload.job_ids))
        .values(**update_values)
        .returning(JobOffer.id)
    )
    result = await db.execute(stmt)
    updated_ids = list(result.scalars().all())
    await db.commit()

    if payload.status == "inbox" and updated_ids:
        job_parser_worker.notify()

    if updated_ids:
        await events_broadcaster.broadcast(
            "jobs_batch_updated",
            RealtimeEventPayload(
                job_ids=updated_ids,
                status=payload.status,
                message="Masowo zaktualizowano statusy ofert",
            ),
        )

    return JobBatchResult(affected_count=len(updated_ids))


@router.post(
    "/batch/delete",
    response_model=JobBatchResult,
    summary="Batch delete multiple job offers",
)
async def batch_delete_jobs(
    payload: JobBatchDelete,
    db: AsyncSession = Depends(get_db_session),
) -> JobBatchResult:
    """Batch delete specified job offers and cascading child records."""
    stmt = delete(JobOffer).where(JobOffer.id.in_(payload.job_ids)).returning(JobOffer.id)
    result = await db.execute(stmt)
    deleted_ids = list(result.scalars().all())
    await db.commit()

    AttachmentService.cleanup_job_files(deleted_ids)

    if deleted_ids:
        await events_broadcaster.broadcast(
            "jobs_batch_deleted",
            RealtimeEventPayload(
                job_ids=deleted_ids,
                message="Masowo usunięto oferty",
            ),
        )

    return JobBatchResult(affected_count=len(deleted_ids))


@router.get(
    "/{job_id}",
    response_model=JobOfferRead,
    summary="Get single job offer by UUID",
)
async def get_job_by_id(
    job_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> JobOfferRead:
    """Fetch complete details of a specific job offer."""
    stmt = select(JobOffer).where(JobOffer.id == job_id)
    result = await db.execute(stmt)
    job = result.scalar_one_or_none()

    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Job offer with ID '{job_id}' not found",
        )

    next_interview = await _get_next_interview_for_job(job.id, db)
    return _to_job_offer_read(job, next_interview)


@router.patch(
    "/{job_id}",
    response_model=JobOfferRead,
    summary="Update job offer status or details",
)
async def update_job_by_id(
    job_id: UUID,
    update_data: JobOfferUpdate,
    db: AsyncSession = Depends(get_db_session),
) -> JobOfferRead:
    """Update fields on an existing job offer (e.g. stage transition in Kanban)."""
    stmt = select(JobOffer).where(JobOffer.id == job_id)
    result = await db.execute(stmt)
    job = result.scalar_one_or_none()

    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Job offer with ID '{job_id}' not found",
        )

    update_dict = update_data.model_dump(exclude_unset=True)

    # Business rules: reject transient 'parsing' status and expired unapplied restores
    target_status = update_dict.get("status")
    if target_status:
        validate_manual_status(target_status)
        validate_restore_deadline(
            job.status,
            target_status,
            job.application_deadline,
            job.applied_at,
        )

    # Automatically set applied_at if transitioned to 'applied' and not previously set
    if (
        update_dict.get("status") == "applied"
        and not job.applied_at
        and "applied_at" not in update_dict
    ):
        job.applied_at = datetime.now(UTC)

    for field, value in update_dict.items():
        setattr(job, field, value)

    await db.commit()
    await db.refresh(job)
    if job.status == "inbox":
        job_parser_worker.notify()
    await events_broadcaster.broadcast(
        "job_updated",
        RealtimeEventPayload(
            job_id=job.id,
            role_title=job.role_title,
            company_name=job.company_name,
            status=job.status,
            message="Zaktualizowano dane oferty",
        ),
    )
    next_interview = await _get_next_interview_for_job(job.id, db)
    return _to_job_offer_read(job, next_interview)


@router.post(
    "/{job_id}/follow-up",
    response_model=FollowUpGenerateResponse,
    summary="Generate AI follow-up message for this offer",
)
async def generate_follow_up_message(
    job_id: UUID,
    payload: FollowUpGenerateRequest,
    db: AsyncSession = Depends(get_db_session),
) -> FollowUpGenerateResponse:
    """Generate a tailored follow-up reminder message for recruiter or hiring manager."""
    stmt = select(JobOffer).where(JobOffer.id == job_id)
    result = await db.execute(stmt)
    job = result.scalar_one_or_none()

    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Job offer with ID '{job_id}' not found",
        )

    applied_date_str = (
        job.applied_at.strftime("%d.%m.%Y")
        if job.applied_at
        else (job.created_at.strftime("%d.%m.%Y") if job.created_at else None)
    )

    result_dict = await llm_client.generate_follow_up(
        role_title=job.role_title or "Specjalista IT",
        company_name=job.company_name or "Pracodawca",
        applied_at_str=applied_date_str,
        tone=payload.tone,
        platform=payload.platform,
        custom_notes=payload.custom_notes,
    )
    return FollowUpGenerateResponse(**result_dict)


@router.post(
    "/{job_id}/reparse",
    response_model=JobOfferRead,
    summary="Trigger manual re-parsing of a job offer",
)
async def reparse_job(
    job_id: UUID,
    mode: str = Query(
        "ai", description="Parsing strategy: 'ai' for LLM, 'traditional' for heuristic"
    ),
    db: AsyncSession = Depends(get_db_session),
) -> JobOfferRead:
    """Manually invoke LLM or traditional heuristic parsing on an offer."""
    try:
        job = await reparse_job_by_id(job_id, db, mode=mode)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(err),
        ) from err
    next_interview = await _get_next_interview_for_job(job.id, db)
    return _to_job_offer_read(job, next_interview)


@router.post(
    "/{job_id}/recalculate-match",
    response_model=JobOfferRead,
    summary="Manually recalculate candidate-to-offer fit report",
)
async def recalculate_job_match(
    job_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> JobOfferRead:
    """Recalculate candidate match report on explicit manual user request."""
    stmt = select(JobOffer).where(JobOffer.id == job_id)
    result = await db.execute(stmt)
    job = result.scalar_one_or_none()
    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Oferta pracy nie została znaleziona",
        )
    try:
        await recalculate_job_match_report(db, job)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        ) from err
    except RuntimeError as err:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(err),
        ) from err

    next_interview = await _get_next_interview_for_job(job.id, db)
    return _to_job_offer_read(job, next_interview)


@router.delete(
    "/{job_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a job offer",
)
async def delete_job_by_id(
    job_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> None:
    """Permanently delete a tracked job offer and cascading events/CV versions."""
    stmt = select(JobOffer).where(JobOffer.id == job_id)
    result = await db.execute(stmt)
    job = result.scalar_one_or_none()

    if not job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Job offer with ID '{job_id}' not found",
        )

    deleted_id = job.id
    role_title = job.role_title
    company_name = job.company_name

    await db.delete(job)
    await db.commit()

    AttachmentService.cleanup_job_files([deleted_id])

    await events_broadcaster.broadcast(
        "job_deleted",
        RealtimeEventPayload(
            job_id=deleted_id,
            role_title=role_title,
            company_name=company_name,
            message="Usunięto ofertę",
        ),
    )
