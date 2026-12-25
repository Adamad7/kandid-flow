"""CV generation, versioning, live preview, and export endpoints."""

import copy
import logging
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db_session
from app.models.candidate import CandidateProfile
from app.models.cv import CVVersion
from app.models.job import JobOffer
from app.schemas.candidate import CandidateContactInfo, CandidateSectionBlock
from app.schemas.cv import (
    CVGenerateRequest,
    CVLayoutSchema,
    CVPreviewRequest,
    CVPreviewResponse,
    CVRefineBlockRequest,
    CVRefineBlockResponse,
    CVVersionDuplicateRequest,
    CVVersionRead,
    CVVersionUpdate,
    CVVersionWithJobRead,
    CVVisualAuditRequest,
    CVVisualAuditResponse,
)
from app.services.cv_generator import cv_generator
from app.services.typst_compiler import TypstCompilationError, typst_compiler

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/cv", tags=["CV"])


async def _resolve_cv_data(
    request: CVPreviewRequest,
    db: AsyncSession,
) -> CVLayoutSchema:
    """Assemble normalized CVLayoutSchema payload for Typst compiler."""
    # Query candidate profile if available
    stmt = select(CandidateProfile).limit(1)
    result = await db.execute(stmt)
    candidate = result.scalar_one_or_none()

    candidate_name = candidate.full_name if candidate else "Jan Kowalski"
    contact_info = (
        CandidateContactInfo.model_validate(candidate.contact_info)
        if candidate and candidate.contact_info
        else CandidateContactInfo()
    )

    # Handle explicit layout schema if supplied
    if request.layout_schema:
        layout = request.layout_schema
        if not layout.full_name:
            layout.full_name = candidate_name
        if not layout.contact_info:
            layout.contact_info = contact_info
        if not layout.language:
            layout.language = request.language
        if not layout.job_title and request.job_offer_id:
            from app.models.job import JobOffer

            stmt_job = select(JobOffer).where(JobOffer.id == request.job_offer_id)
            res_job = await db.execute(stmt_job)
            job = res_job.scalar_one_or_none()
            if job and job.role_title:
                layout.job_title = job.role_title
        return layout

    job_title: str | None = None
    if request.job_offer_id:
        from app.models.job import JobOffer

        stmt_job = select(JobOffer).where(JobOffer.id == request.job_offer_id)
        res_job = await db.execute(stmt_job)
        job = res_job.scalar_one_or_none()
        if job and job.role_title:
            job_title = job.role_title

    # Otherwise construct from candidate profile knowledge base
    active_sections: list[CandidateSectionBlock] = []
    if candidate and candidate.sections:
        for sec in candidate.sections:
            sec_dict = sec if isinstance(sec, dict) else sec.model_dump(mode="json")
            sec_id = sec_dict.get("id") or sec_dict.get("type")
            if not request.sections or (sec_id in request.sections):
                active_sections.append(sec)

    return CVLayoutSchema(
        full_name=candidate_name,
        job_title=job_title,
        contact_info=contact_info,
        language=request.language,
        sections=active_sections,
    )


@router.post(
    "/preview",
    response_model=CVPreviewResponse,
    summary="Generate real-time multi-page vector SVG preview of CV",
)
async def preview_cv(
    request: CVPreviewRequest,
    db: AsyncSession = Depends(get_db_session),
) -> CVPreviewResponse:
    """Compile CV sections into vector SVG strings (one per page) for live web preview."""
    cv_data = await _resolve_cv_data(request, db)

    try:
        svg_pages = typst_compiler.compile_to_svg(
            cv_data,
            section_only=request.section_only,
        )
        return CVPreviewResponse(
            svg_pages=svg_pages,
            svg_content="\n".join(svg_pages),
            version_id=None,
        )
    except TypstCompilationError as err:
        logger.error("Typst preview compilation failed: %s", err)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Typst compilation failed: {err.message}",
        ) from err


@router.post(
    "/export-pdf",
    response_class=Response,
    summary="Compile and download binary PDF resume",
)
async def export_cv_pdf(
    request: CVPreviewRequest,
    db: AsyncSession = Depends(get_db_session),
) -> Response:
    """Compile CV into binary PDF document for direct download."""
    cv_data = await _resolve_cv_data(request, db)

    try:
        pdf_bytes = typst_compiler.compile_to_pdf(cv_data)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": 'attachment; filename="cv.pdf"'},
        )
    except TypstCompilationError as err:
        logger.error("Typst PDF export failed: %s", err)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Typst PDF compilation failed: {err.message}",
        ) from err


@router.post(
    "/generate",
    response_model=CVVersionRead,
    status_code=status.HTTP_201_CREATED,
    summary="Generate a tailored CV version using preset or profile baseline",
)
async def generate_cv(
    request: CVGenerateRequest,
    db: AsyncSession = Depends(get_db_session),
) -> CVVersionRead:
    """Synthesize job-tailored CV version from preset or candidate profile and persist it."""
    cv_version = await cv_generator.generate_tailored_cv(request, db)
    return CVVersionRead.model_validate(cv_version)


def _to_cv_with_job(
    version: CVVersion,
    role_title: str | None,
    company_name: str | None,
    job_status: str | None,
) -> CVVersionWithJobRead:
    base = CVVersionRead.model_validate(version)
    return CVVersionWithJobRead(
        **base.model_dump(),
        job_role_title=role_title,
        job_company_name=company_name,
        job_status=job_status,
    )


@router.get(
    "",
    response_model=list[CVVersionWithJobRead],
    summary="List all CV versions across all job offers",
)
async def list_all_cv_versions(
    db: AsyncSession = Depends(get_db_session),
) -> list[CVVersionWithJobRead]:
    """Retrieve all saved CV versions enriched with their job offer title and company."""
    stmt = (
        select(CVVersion, JobOffer.role_title, JobOffer.company_name, JobOffer.status)
        .outerjoin(JobOffer, CVVersion.job_offer_id == JobOffer.id)
        .order_by(CVVersion.created_at.desc())
    )
    result = await db.execute(stmt)
    rows = result.all()
    return [
        _to_cv_with_job(version, role_title, company_name, job_status)
        for version, role_title, company_name, job_status in rows
    ]


@router.get(
    "/versions/{job_offer_id}",
    response_model=list[CVVersionRead],
    summary="Get all CV versions for a specific job offer",
)
async def get_cv_versions(
    job_offer_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> list[CVVersionRead]:
    """Retrieve all tailored CV versions for a job offer ordered by version number."""
    stmt = (
        select(CVVersion)
        .where(CVVersion.job_offer_id == job_offer_id)
        .order_by(CVVersion.version_number.desc())
    )
    result = await db.execute(stmt)
    versions = result.scalars().all()
    return [CVVersionRead.model_validate(v) for v in versions]


@router.get(
    "/{cv_version_id}",
    response_model=CVVersionRead,
    summary="Get a specific CV version by ID",
)
async def get_cv_version_by_id(
    cv_version_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> CVVersionRead:
    """Retrieve a single CV version by unique identifier."""
    stmt = select(CVVersion).where(CVVersion.id == cv_version_id)
    result = await db.execute(stmt)
    version = result.scalar_one_or_none()

    if not version:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"CV version with ID '{cv_version_id}' not found",
        )

    return CVVersionRead.model_validate(version)


@router.patch(
    "/{cv_version_id}",
    response_model=CVVersionRead,
    summary="Update an existing CV version",
)
async def update_cv_version(
    cv_version_id: UUID,
    update_data: CVVersionUpdate,
    db: AsyncSession = Depends(get_db_session),
) -> CVVersionRead:
    """Modify content blocks or active state of an existing CV version."""
    stmt = select(CVVersion).where(CVVersion.id == cv_version_id)
    result = await db.execute(stmt)
    version = result.scalar_one_or_none()

    if not version:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"CV version with ID '{cv_version_id}' not found",
        )

    update_dict = update_data.model_dump(exclude_unset=True)
    for field, value in update_dict.items():
        if field in ("layout_schema", "match_report") and hasattr(value, "model_dump"):
            value = value.model_dump(mode="json")
        setattr(version, field, value)

    await db.commit()
    await db.refresh(version)
    return CVVersionRead.model_validate(version)


@router.delete(
    "/{cv_version_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a CV version",
)
async def delete_cv_version(
    cv_version_id: UUID,
    db: AsyncSession = Depends(get_db_session),
) -> None:
    """Permanently delete a saved CV version."""
    stmt = select(CVVersion).where(CVVersion.id == cv_version_id)
    result = await db.execute(stmt)
    version = result.scalar_one_or_none()

    if not version:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"CV version with ID '{cv_version_id}' not found",
        )

    await db.delete(version)
    await db.commit()
    logger.info("Deleted CV version %s", cv_version_id)


@router.post(
    "/{cv_version_id}/duplicate",
    response_model=CVVersionWithJobRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new CV version cloned from an existing CV version",
)
async def duplicate_cv_version(
    cv_version_id: UUID,
    payload: CVVersionDuplicateRequest = Body(default_factory=CVVersionDuplicateRequest),
    db: AsyncSession = Depends(get_db_session),
) -> CVVersionWithJobRead:
    """Clone an existing CV version into a new version for the same or another job offer."""
    stmt = select(CVVersion).where(CVVersion.id == cv_version_id)
    result = await db.execute(stmt)
    source = result.scalar_one_or_none()

    if not source:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"CV version with ID '{cv_version_id}' not found",
        )

    target_job_id = payload.target_job_offer_id or source.job_offer_id
    job_res = await db.execute(select(JobOffer).where(JobOffer.id == target_job_id))
    target_job = job_res.scalar_one_or_none()
    if not target_job:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Target job offer with ID '{target_job_id}' not found",
        )

    max_ver_res = await db.execute(
        select(func.coalesce(func.max(CVVersion.version_number), 0)).where(
            CVVersion.job_offer_id == target_job_id
        )
    )
    next_version = int(max_ver_res.scalar_one()) + 1

    cloned_layout = copy.deepcopy(source.layout_schema)
    source_label = source.title or f"CV v{source.version_number}"
    new_title = payload.title if payload.title is not None else f"{source_label} (kopia)"

    new_version = CVVersion(
        job_offer_id=target_job_id,
        parent_preset_id=source.parent_preset_id,
        version_number=next_version,
        title=new_title[:200],
        is_active=True,
        language=source.language,
        layout_schema=cloned_layout,
        match_report=copy.deepcopy(source.match_report),
        change_summary=f"Utworzono na podstawie {source_label}",
    )
    db.add(new_version)
    await db.commit()
    await db.refresh(new_version)

    logger.info(
        "Duplicated CV version %s into %s (v%d for job %s)",
        source.id,
        new_version.id,
        next_version,
        target_job_id,
    )
    return _to_cv_with_job(
        new_version,
        target_job.role_title,
        target_job.company_name,
        target_job.status,
    )


@router.post(
    "/{cv_version_id}/refine-block",
    response_model=CVRefineBlockResponse,
    summary="Inline AI refinement of a single CV section block",
)
async def refine_cv_block(
    cv_version_id: UUID,
    payload: CVRefineBlockRequest,
    db: AsyncSession = Depends(get_db_session),
) -> CVRefineBlockResponse:
    """Apply inline AI refinement prompt to a specific block (or preview diff before commit)."""
    refined_raw, updated_version, change_explanation, applied = await cv_generator.refine_block(
        cv_version_id=cv_version_id,
        block_id=payload.block_id,
        instruction=payload.instruction,
        db=db,
        current_block=payload.current_block,
        preview_only=payload.preview_only,
        item_index=payload.item_index,
        conversation_history=payload.conversation_history,
        llm_provider=payload.llm_provider,
        llm_model=payload.llm_model,
        enable_thinking=payload.enable_thinking,
        ai_model_id=payload.ai_model_id,
    )

    return CVRefineBlockResponse(
        block_id=payload.block_id,
        refined_block=refined_raw,
        change_explanation=change_explanation,
        applied=applied,
        version=CVVersionRead.model_validate(updated_version) if updated_version else None,
    )


@router.post(
    "/{cv_version_id}/audit-visual",
    response_model=CVVisualAuditResponse,
    summary="Run multimodal PDF recruiter audit on a CV version",
)
async def audit_cv_visual(
    cv_version_id: UUID,
    payload: CVVisualAuditRequest = Body(default_factory=CVVisualAuditRequest),
    db: AsyncSession = Depends(get_db_session),
) -> CVVisualAuditResponse:
    """Compile CV to PDF and run a recruiter visual and content audit via LLM."""
    return await cv_generator.audit_cv_visual(
        cv_version_id=cv_version_id,
        request=payload,
        db=db,
    )
