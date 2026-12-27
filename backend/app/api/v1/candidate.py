"""Candidate Profile knowledge base API endpoints."""

import copy
import logging
from pathlib import Path
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.database import get_db_session
from app.models.candidate import CandidateProfile
from app.schemas.candidate import (
    DEFAULT_SECTION_CONFIGS,
    CandidateAIFillRequest,
    CandidateProfileRead,
    CandidateProfileUpdate,
)
from app.services.candidate_parser import candidate_parser

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/candidate", tags=["Candidate"])

_MAX_AI_FILL_FILE_BYTES = 1_048_576
_MAX_AI_FILL_PDF_BYTES = 10_485_760
_ALLOWED_AI_FILL_EXTENSIONS = {".txt", ".md", ".pdf"}


@router.get(
    "",
    response_model=CandidateProfileRead,
    summary="Get candidate profile knowledge base",
)
async def get_candidate_profile(
    db: AsyncSession = Depends(get_db_session),
) -> CandidateProfileRead:
    """Fetch singleton candidate profile knowledge base."""
    stmt = select(CandidateProfile).limit(1)
    result = await db.execute(stmt)
    candidate = result.scalar_one_or_none()

    if not candidate:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Candidate profile has not been initialized yet",
        )

    return CandidateProfileRead.model_validate(candidate)


@router.put(
    "",
    response_model=CandidateProfileRead,
    summary="Update candidate profile knowledge base",
)
async def update_candidate_profile(
    update_data: CandidateProfileUpdate,
    db: AsyncSession = Depends(get_db_session),
) -> CandidateProfileRead:
    """Update candidate profile knowledge base blocks or contact details."""
    stmt = select(CandidateProfile).limit(1)
    result = await db.execute(stmt)
    candidate = result.scalar_one_or_none()

    contact_dict = (
        update_data.contact_info.model_dump(mode="json") if update_data.contact_info else {}
    )
    sections_list = [
        s.model_dump(mode="json") if hasattr(s, "model_dump") else s
        for s in (update_data.sections or [])
    ]
    default_sections_list = (
        [
            d.model_dump(mode="json") if hasattr(d, "model_dump") else d
            for d in update_data.default_sections
        ]
        if update_data.default_sections is not None
        else copy.deepcopy(DEFAULT_SECTION_CONFIGS)
    )

    if not candidate:
        candidate = CandidateProfile(
            full_name=update_data.full_name or "Jan Kowalski",
            contact_info=contact_dict,
            sections=sections_list,
            default_sections=default_sections_list,
        )
        db.add(candidate)
    else:
        update_dict = update_data.model_dump(exclude_unset=True)
        for field, value in update_dict.items():
            if field == "contact_info":
                if value is None:
                    value = {}
                elif hasattr(value, "model_dump"):
                    value = value.model_dump(mode="json")
            elif field == "sections":
                if value is None:
                    value = []
                elif isinstance(value, list):
                    value = [
                        s.model_dump(mode="json") if hasattr(s, "model_dump") else s for s in value
                    ]
            elif field == "default_sections":
                if value is None:
                    value = copy.deepcopy(DEFAULT_SECTION_CONFIGS)
                elif isinstance(value, list):
                    value = [
                        d.model_dump(mode="json") if hasattr(d, "model_dump") else d for d in value
                    ]
            setattr(candidate, field, value)
            if field in ("contact_info", "sections", "default_sections"):
                flag_modified(candidate, field)

    await db.commit()
    await db.refresh(candidate)
    return CandidateProfileRead.model_validate(candidate)


@router.post(
    "/reset-default",
    response_model=CandidateProfileRead,
    summary="Reset candidate profile to baseline default data",
)
async def reset_candidate_profile_to_default(
    db: AsyncSession = Depends(get_db_session),
) -> CandidateProfileRead:
    """Reset candidate profile knowledge base to default benchmark data (Jan Kowalski)."""
    candidate = await candidate_parser.reset_to_default(db)
    return CandidateProfileRead.model_validate(candidate)


async def _execute_ai_fill(
    request: CandidateAIFillRequest,
    db: AsyncSession,
) -> CandidateProfileRead:
    """Execute candidate AI fill with clean HTTP status mapping."""
    try:
        candidate = await candidate_parser.parse_and_apply(request, db)
        return CandidateProfileRead.model_validate(candidate)
    except HTTPException:
        raise
    except (ValidationError, ValueError) as exc:
        logger.warning("AI fill validation error: %s", exc)
        raise HTTPException(
            status_code=422,
            detail=f"Nieprawidłowe dane wejściowe dla przetwarzania AI: {exc}",
        ) from exc
    except RuntimeError as exc:
        logger.error("AI fill LLM execution failure: %s", exc, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        logger.error("AI fill unexpected failure: %s", exc, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Błąd podczas przetwarzania profilu przez AI: {exc}",
        ) from exc


@router.post(
    "/ai-fill",
    response_model=CandidateProfileRead,
    summary="Fill candidate profile knowledge base using AI parsing",
)
async def ai_fill_candidate_profile(
    request: CandidateAIFillRequest,
    db: AsyncSession = Depends(get_db_session),
) -> CandidateProfileRead:
    """Extract candidate profile details from raw text and merge or replace knowledge base."""
    return await _execute_ai_fill(request, db)


@router.post(
    "/ai-fill-file",
    response_model=CandidateProfileRead,
    summary="Fill candidate profile knowledge base from uploaded .txt/.md/.pdf file",
)
async def ai_fill_candidate_profile_from_file(
    file: UploadFile = File(
        ..., description="Plik tekstowy (.txt, .md) lub dokument PDF (.pdf) do przetworzenia"
    ),
    mode: Literal["merge", "replace"] = Form("merge"),
    llm_provider: Literal[
        "default", "local", "api", "ollama", "gemini", "openai", "openrouter"
    ] = Form("default"),
    llm_model: str | None = Form(None),
    api_key: str | None = Form(None),
    enable_thinking: bool | None = Form(None),
    context_window: int | None = Form(None),
    ai_model_id: UUID | None = Form(None),
    db: AsyncSession = Depends(get_db_session),
) -> CandidateProfileRead:
    """Extract candidate profile details from an uploaded .txt, .md, or .pdf file."""
    filename = (file.filename or "").strip()
    ext = Path(filename).suffix.lower()
    if ext not in _ALLOWED_AI_FILL_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Nieobsługiwany format pliku. Prześlij plik tekstowy (.txt, .md) lub dokument .pdf."
            ),
        )

    clean_model = llm_model.strip() or None if llm_model is not None else None
    clean_api_key = api_key.strip() or None if api_key is not None else None

    if ext == ".pdf":
        raw_bytes = await file.read(_MAX_AI_FILL_PDF_BYTES + 1)
        if len(raw_bytes) > _MAX_AI_FILL_PDF_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Plik PDF przekracza maksymalny dozwolony rozmiar 10 MB.",
            )
        if len(raw_bytes) < 10 or not raw_bytes.startswith(b"%PDF-"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Przesłany plik nie jest poprawnym dokumentem PDF.",
            )
        if context_window is not None and not (2048 <= context_window <= 2_000_000):
            raise HTTPException(
                status_code=422,
                detail="Rozmiar okna kontekstowego musi mieścić się w zakresie 2048–2000000.",
            )
        try:
            candidate = await candidate_parser.parse_pdf_and_apply(
                pdf_bytes=raw_bytes,
                mode=mode,
                llm_provider=llm_provider,
                llm_model=clean_model,
                api_key=clean_api_key,
                enable_thinking=enable_thinking,
                context_window=context_window,
                ai_model_id=ai_model_id,
                db=db,
            )
            return CandidateProfileRead.model_validate(candidate)
        except HTTPException:
            raise
        except (ValidationError, ValueError) as exc:
            logger.warning("AI PDF fill validation error: %s", exc)
            raise HTTPException(
                status_code=422,
                detail=f"Nieprawidłowe dane wejściowe dla przetwarzania PDF: {exc}",
            ) from exc
        except RuntimeError as exc:
            logger.error("AI PDF fill LLM execution failure: %s", exc, exc_info=True)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=str(exc),
            ) from exc
        except Exception as exc:
            logger.error("AI PDF fill unexpected failure: %s", exc, exc_info=True)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Błąd podczas przetwarzania dokumentu PDF przez AI: {exc}",
            ) from exc

    raw_bytes = await file.read(_MAX_AI_FILL_FILE_BYTES + 1)
    if len(raw_bytes) > _MAX_AI_FILL_FILE_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Plik przekracza maksymalny dozwolony rozmiar 1 MB.",
        )

    if b"\x00" in raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Plik zawiera dane binarne i nie może zostać przetworzony jako tekst.",
        )

    try:
        decoded_text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nie udało się zdekodować pliku jako UTF-8. Zapisz plik w kodowaniu UTF-8.",
        ) from exc

    stripped_text = decoded_text.strip()
    if len(stripped_text) < 5:
        raise HTTPException(
            status_code=422,
            detail="Zawartość pliku jest zbyt krótka (wymagane co najmniej 5 znaków tekstu).",
        )
    if len(stripped_text) > 200_000:
        raise HTTPException(
            status_code=422,
            detail="Zawartość pliku przekracza maksymalny limit 200 000 znaków.",
        )

    try:
        request = CandidateAIFillRequest(
            text=stripped_text,
            mode=mode,
            llm_provider=llm_provider,
            llm_model=clean_model,
            api_key=clean_api_key,
            enable_thinking=enable_thinking,
            context_window=context_window,
            ai_model_id=ai_model_id,
        )
    except ValidationError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Nieprawidłowe parametry żądania: {exc}",
        ) from exc

    return await _execute_ai_fill(request, db)
