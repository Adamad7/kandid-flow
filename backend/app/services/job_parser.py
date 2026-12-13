"""Resilient database-backed job parsing worker, FIFO queue, and URL canonicalizer."""

import asyncio
import logging
import re
from datetime import datetime
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

import app.database as app_db
from app.config import get_app_today
from app.models.job import JobOffer
from app.models.settings import AppSettings
from app.schemas.job import (
    JobParsingLLMOutput,
    JobParsingMicroLLMOutput,
    StructuredJobData,
)
from app.schemas.realtime import RealtimeEventPayload
from app.services.events_broadcaster import events_broadcaster
from app.services.heuristic_job_parser import (
    COT_MARKERS_REGEX,
    GENERIC_WORK_MODEL_LABELS,
    GENERIC_WORK_MODEL_REGEX,
    HYBRID_DETECTION_REGEX,
    META_REASONING_REGEX,
    PAREN_REMARKS_REGEX,
    TRANSITIONAL_HYBRID_REGEX,
    detect_contract_type,
    parse_job_heuristically,
    prepare_description_for_llm,
    sanitize_work_model_details,
)
from app.services.llm_client import llm_client

logger = logging.getLogger(__name__)

# Re-export work model helpers for backwards compatibility
__all__ = [
    "COT_MARKERS_REGEX",
    "GENERIC_WORK_MODEL_LABELS",
    "GENERIC_WORK_MODEL_REGEX",
    "HYBRID_DETECTION_REGEX",
    "META_REASONING_REGEX",
    "PAREN_REMARKS_REGEX",
    "TRANSITIONAL_HYBRID_REGEX",
    "JobParserWorker",
    "POST_APP_STATUSES",
    "auto_archive_expired_jobs",
    "canonicalize_url",
    "job_parser_worker",
    "reparse_job_by_id",
    "sanitize_work_model_details",
]

# Post-application statuses preserved across manual re-parsing
POST_APP_STATUSES: set[str] = {"applied", "interview", "offer", "rejected", "archived"}

# Query parameters to strip for canonical URL normalization
TRACKING_PARAMS = {
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "searchid",
    "search_id",
    "trk",
    "trackingid",
    "tracking_id",
    "refid",
    "ref_id",
    "fbclid",
    "gclid",
    "source",
    "ebp",
    "recommendedflavor",
    "position",
    "pagenum",
    "alternatechannel",
    "lipi",
    "isjobsearch",
}


_LINKEDIN_JOB_VIEW_RE = re.compile(r"/jobs/view/(?:[^/?#]*-)?(\d+)")


def canonicalize_url(url: str) -> str:
    """Canonicalize job offer URL by stripping tracking and analytics parameters."""
    if not url:
        return ""

    parsed = urlparse(url.strip())
    query_items = parse_qsl(parsed.query, keep_blank_values=False)
    netloc = parsed.netloc.lower()
    path = parsed.path

    if "linkedin.com" in netloc:
        for key, value in query_items:
            if key.lower() in ("currentjobid", "jobid") and value.isdigit():
                return f"https://www.linkedin.com/jobs/view/{value}"
        linkedin_match = _LINKEDIN_JOB_VIEW_RE.search(path)
        if linkedin_match:
            return f"https://www.linkedin.com/jobs/view/{linkedin_match.group(1)}"

    filtered_items = [
        (k, v)
        for k, v in query_items
        if k.lower() not in TRACKING_PARAMS and not k.lower().startswith("utm_")
    ]
    new_query = urlencode(filtered_items)

    if len(path) > 1 and path.endswith("/"):
        path = path.rstrip("/")

    if "justjoin.it" in netloc and path.startswith("/oferta-pracy/"):
        path = "/job-offer/" + path[len("/oferta-pracy/") :]

    return urlunparse(
        (
            parsed.scheme.lower(),
            netloc,
            path,
            parsed.params,
            new_query,
            "",
        )
    )


def _merge_tech_stack_case_insensitive(*lists: list[str]) -> list[str]:
    """Merge multiple technology lists preserving order and deduplicating case-insensitively."""
    merged: list[str] = []
    seen: set[str] = set()
    for items in lists:
        for item in items:
            if not isinstance(item, str):
                continue
            clean = item.strip()
            if not clean:
                continue
            key = clean.lower()
            if key not in seen:
                seen.add(key)
                merged.append(clean)
    return merged


def _coerce_llm_list_fields(raw_dict: dict[str, object]) -> dict[str, object]:
    """Ensure list fields in raw LLM dictionary are lists rather than None."""
    coerced = dict(raw_dict)
    for field_name in ("must_have", "nice_to_have", "tech_stack", "benefits", "locations"):
        val = coerced.get(field_name)
        if val is None:
            coerced[field_name] = []
        elif isinstance(val, list):
            coerced[field_name] = [str(item).strip() for item in val if item is not None]
    return coerced


def _build_work_model_rule() -> str:
    """Return concise work model & office attendance prompt rule."""
    return (
        "CRITICAL WORK MODEL & ATTENDANCE RULE: Inspect the description for any mandatory "
        "office attendance, periodic office visits, hybrid schedules, or in-office onboarding "
        "(e.g. 'Początkowo praca z biura, następnie hybrydowo').\n"
        "- If ANY office attendance or hybrid/onboarding office requirement is stated, set "
        "work_model='hybrid' and work_model_details to a SHORT FACTUAL PHRASE (MAX 10 WORDS, "
        "e.g. '1-2 dni w tygodniu w biurze').\n"
        "- If 100% remote with no office requirement, set work_model='remote' and "
        "work_model_details=null. If full-time office, set work_model='onsite' and "
        "work_model_details=null.\n"
        "- NEVER write explanations, reasoning, rule citations, or generic labels like "
        "'Zdalnie'/'Remote' in work_model_details."
    )


def _build_language_rule(target_lang: str) -> str:
    """Return concise language preservation rule."""
    lang_label = "POLISH" if target_lang == "pl" else "ENGLISH"
    return (
        f"LANGUAGE RULE: Write all descriptive output fields strictly in {lang_label}. "
        "Keep standard technical keywords/tool names (e.g. Python, Docker) in standard notation."
    )


async def auto_archive_expired_jobs(session: AsyncSession) -> list[UUID]:
    """Auto-archive expired job offers where application deadline has passed without submission."""
    today = get_app_today()
    stmt = select(JobOffer).where(
        JobOffer.status.in_(["inbox", "failed_parsing", "ready"]),
        JobOffer.applied_at.is_(None),
        JobOffer.application_deadline.is_not(None),
        JobOffer.application_deadline < today,
    )
    result = await session.execute(stmt)
    expired_jobs = list(result.scalars().all())

    if not expired_jobs:
        return []

    archived_ids: list[UUID] = []
    for job in expired_jobs:
        job.status = "archived"
        job.updated_at = func.now()
        archived_ids.append(job.id)

    await session.commit()

    for job in expired_jobs:
        await events_broadcaster.broadcast(
            "job_updated",
            RealtimeEventPayload(
                job_id=job.id,
                role_title=job.role_title,
                company_name=job.company_name,
                status=job.status,
                message="Oferta została automatycznie zarchiwizowana po upływie terminu zgłoszeń",
            ),
        )

    logger.info("Auto-archived %d expired job offer(s)", len(archived_ids))
    return archived_ids


class JobParserWorker:
    """Background worker processing inbox offers sequentially in strict FIFO order."""

    def __init__(self, poll_interval_seconds: float = 3.0) -> None:
        self.poll_interval = poll_interval_seconds
        self.is_running = False
        self._task: asyncio.Task[None] | None = None
        self._lock_instance: asyncio.Lock | None = None
        self._lock_loop: asyncio.AbstractEventLoop | None = None
        self._wake_event_instance: asyncio.Event | None = None
        self._wake_event_loop: asyncio.AbstractEventLoop | None = None

    @property
    def _parse_lock(self) -> asyncio.Lock:
        """Return an asyncio.Lock bound to the currently running event loop."""
        try:
            current_loop = asyncio.get_running_loop()
        except RuntimeError:
            current_loop = None

        if self._lock_instance is None or (
            current_loop is not None and self._lock_loop is not current_loop
        ):
            self._lock_instance = asyncio.Lock()
            self._lock_loop = current_loop
        return self._lock_instance

    @property
    def _wake_event(self) -> asyncio.Event:
        """Return an asyncio.Event bound to the currently running event loop."""
        try:
            current_loop = asyncio.get_running_loop()
        except RuntimeError:
            current_loop = None

        if self._wake_event_instance is None or (
            current_loop is not None and self._wake_event_loop is not current_loop
        ):
            self._wake_event_instance = asyncio.Event()
            self._wake_event_loop = current_loop
        return self._wake_event_instance

    def notify(self) -> None:
        """Wake the background worker immediately when a new inbox job arrives."""
        self._wake_event.set()

    def start(self) -> None:
        """Start worker background task loop."""
        if self._task is None or self._task.done():
            self.is_running = True
            self._task = asyncio.create_task(self._run_loop())
            logger.info("JobParserWorker background queue started")

    async def stop(self) -> None:
        """Stop worker background task gracefully."""
        self.is_running = False
        self._wake_event.set()
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            logger.info("JobParserWorker background queue stopped")

    async def _recover_stuck_parsing_jobs(self) -> int:
        """Reset any orphaned 'parsing' jobs from prior crashes back to 'inbox'."""
        async with app_db.async_session_factory() as session:
            stmt = (
                update(JobOffer)
                .where(JobOffer.status == "parsing")
                .values(status="inbox", error_message=None)
                .returning(JobOffer.id)
            )
            result = await session.execute(stmt)
            recovered_ids = list(result.scalars().all())
            await session.commit()
            if recovered_ids:
                logger.warning(
                    "Recovered %d stuck 'parsing' job offer(s) back to 'inbox'",
                    len(recovered_ids),
                )
            return len(recovered_ids)

    async def _is_auto_parse_manual(self) -> bool:
        """Check whether AppSettings.auto_parse_mode is set to 'manual'."""
        try:
            async with app_db.async_session_factory() as session:
                stmt = select(AppSettings.auto_parse_mode).where(AppSettings.id == 1)
                res = await session.execute(stmt)
                mode_val = res.scalar_one_or_none()
                return mode_val == "manual"
        except Exception as err:
            logger.warning("Could not read AppSettings.auto_parse_mode: %s", err)
            return False

    async def _run_loop(self) -> None:
        """Continuous FIFO loop waking on notify or poll_interval."""
        try:
            await self._recover_stuck_parsing_jobs()
        except Exception as rec_err:
            logger.warning("Failed to recover stuck parsing jobs on startup: %s", rec_err)

        last_archive_check = 0.0
        while self.is_running:
            try:
                now_ts = asyncio.get_running_loop().time()
                if now_ts - last_archive_check >= 60.0:
                    last_archive_check = now_ts
                    try:
                        async with app_db.async_session_factory() as session:
                            await auto_archive_expired_jobs(session)
                    except Exception as arch_err:
                        logger.warning(
                            "Error running auto_archive_expired_jobs in worker: %s", arch_err
                        )

                self._wake_event.clear()

                processed = False
                if not await self._is_auto_parse_manual():
                    async with self._parse_lock:
                        processed = await self._process_next_job()

                if not processed and self.is_running:
                    try:
                        await asyncio.wait_for(
                            self._wake_event.wait(),
                            timeout=self.poll_interval,
                        )
                    except TimeoutError:
                        pass
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.exception("Unexpected error in JobParserWorker loop: %s", exc)
                await asyncio.sleep(self.poll_interval)

    async def _process_next_job(self) -> bool:
        """Lock and parse a single oldest 'inbox' job offer atomically (strict FIFO)."""
        async with app_db.async_session_factory() as session:
            stmt = (
                select(JobOffer)
                .where(JobOffer.status == "inbox")
                .order_by(JobOffer.created_at.asc())
                .limit(1)
                .with_for_update(skip_locked=True)
            )
            result = await session.execute(stmt)
            job = result.scalar_one_or_none()

            if not job:
                return False

            logger.info("Acquired job offer %s for parsing", job.id)
            job.status = "parsing"
            job.error_message = None
            await session.commit()
            await events_broadcaster.broadcast(
                "job_updated",
                RealtimeEventPayload(
                    job_id=job.id,
                    role_title=job.role_title,
                    company_name=job.company_name,
                    status=job.status,
                    message="Rozpoczęto analizę oferty",
                ),
            )

            await self.parse_job(session, job, mode="hybrid")
            return True

    async def parse_job(
        self,
        session: AsyncSession,
        job: JobOffer,
        mode: str = "hybrid",
        original_status: str | None = None,
    ) -> None:
        """Extract structured data using traditional, hybrid, or full AI mode."""
        try:
            raw_payload = job.raw_payload or {}
            raw_text = str(raw_payload.get("description_text") or "")
            title = job.role_title or raw_payload.get("title") or ""
            company = job.company_name or raw_payload.get("company") or ""
            tech_stack_raw = [str(t) for t in (raw_payload.get("tech_stack_raw") or []) if t]
            requirements_raw = [str(r) for r in (raw_payload.get("requirements_raw") or []) if r]
            company_label = company or "zespole IT"
            role_label = title or "Specjalisty"

            heuristic = parse_job_heuristically(raw_payload, job)
            job.language = heuristic.language
            if not job.contract_type and heuristic.contract_type:
                job.contract_type = heuristic.contract_type

            if mode == "traditional":
                logger.info("Executing traditional (rule-based) parsing for job %s", job.id)
                structured = StructuredJobData(
                    role_summary=f"Rola {role_label} w firmie {company_label}.",
                    must_have=(
                        heuristic.must_have if heuristic.must_have else ["Znajomość technologii IT"]
                    ),
                    nice_to_have=heuristic.nice_to_have,
                    tech_stack=heuristic.tech_stack,
                    benefits=heuristic.benefits,
                    experience_level=heuristic.experience_level or "Mid",
                )
                if heuristic.work_model is not None:
                    job.work_model = heuristic.work_model
                job.work_model_details = heuristic.work_model_details
                if (
                    job.salary_min is None
                    and job.salary_max is None
                    and (heuristic.salary_min is not None or heuristic.salary_max is not None)
                ):
                    job.salary_min = heuristic.salary_min
                    job.salary_max = heuristic.salary_max
                    if heuristic.salary_currency:
                        job.salary_currency = heuristic.salary_currency
                    if heuristic.salary_period:
                        job.salary_period = heuristic.salary_period

            elif (
                mode == "hybrid"
                and heuristic.is_well_structured
                and job.source_portal != "generic"
                and bool(job.role_title)
                and bool(job.company_name)
            ):
                logger.info("Executing Micro-AI hybrid parsing for structured job %s", job.id)
                compressed_desc = prepare_description_for_llm(raw_text, max_chars=3000)
                lang_rule = _build_language_rule(heuristic.language)

                tasks_parts = [
                    "1. Write a concise 2-sentence 'role_summary'.",
                ]
                if heuristic.experience_level is None:
                    tasks_parts.append(
                        "2. Determine 'experience_level' (Intern, Junior, Mid, Senior, or Lead)."
                    )
                else:
                    tasks_parts.append(
                        f"2. Set 'experience_level' to '{heuristic.experience_level}'."
                    )

                work_model_section = ""
                if heuristic.needs_work_model_ai_check:
                    tasks_parts.append(
                        "3. Determine 'work_model' (remote/hybrid/onsite) and concise "
                        "'work_model_details'."
                    )
                    work_model_section = f"\n\n{_build_work_model_rule()}"
                else:
                    tasks_parts.append(
                        "3. Set 'work_model' and 'work_model_details' to null (already resolved)."
                    )

                system_prompt = (
                    "You are an ATS Recruitment Assistant. Return a compact JSON object.\n"
                    + "\n".join(tasks_parts)
                    + work_model_section
                    + f"\n\n{lang_rule}"
                )
                user_prompt = (
                    f"Title: {title}\nCompany: {company}\n"
                    f"Initial Work Model Tag: {job.work_model or 'Not specified'}\n"
                    f"Tech Stack: {', '.join(heuristic.tech_stack[:15])}\n"
                    f"Must-have sample: {'; '.join(heuristic.must_have[:6])}\n\n"
                    f"Description:\n{compressed_desc}"
                )

                parsed_data = await llm_client.generate_json(
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    fallback_data=None,
                    enable_thinking=False,
                    task="job_parsing",
                    response_schema=JobParsingMicroLLMOutput.model_json_schema(),
                    max_tokens=400,
                    temperature=0.1,
                )
                if not isinstance(parsed_data, dict):
                    raise RuntimeError("Model AI zwrócił pustą lub niepoprawną odpowiedź")

                safe_payload = dict(parsed_data)
                if not safe_payload.get("role_summary"):
                    safe_payload["role_summary"] = f"Rola {role_label} w firmie {company_label}."
                micro_out = JobParsingMicroLLMOutput.model_validate(safe_payload)

                structured = StructuredJobData(
                    role_summary=micro_out.role_summary,
                    must_have=heuristic.must_have,
                    nice_to_have=heuristic.nice_to_have,
                    tech_stack=heuristic.tech_stack,
                    benefits=heuristic.benefits,
                    experience_level=heuristic.experience_level or micro_out.experience_level,
                )

                if heuristic.needs_work_model_ai_check:
                    if micro_out.work_model:
                        job.work_model = micro_out.work_model
                    if micro_out.work_model_details:
                        job.work_model_details = sanitize_work_model_details(
                            micro_out.work_model_details
                        )
                    elif job.work_model_details:
                        job.work_model_details = sanitize_work_model_details(job.work_model_details)
                else:
                    if heuristic.work_model is not None:
                        job.work_model = heuristic.work_model
                    job.work_model_details = heuristic.work_model_details

            else:
                # Full-AI branch (mode == 'ai', generic/incomplete offer, or unstructured in hybrid)
                logger.info("Executing Full-AI parsing for job %s (mode=%s)", job.id, mode)
                compressed_desc = prepare_description_for_llm(
                    raw_text, max_chars=4500, strip_about_us=bool(company)
                )
                include_work_model_rule = heuristic.needs_work_model_ai_check or job.work_model in (
                    "remote",
                    None,
                )

                work_model_prompt_block = (
                    f"\n\n{_build_work_model_rule()}" if include_work_model_rule else ""
                )
                language_prompt_block = f"\n\n{_build_language_rule(heuristic.language)}"

                no_hallucination_rule = (
                    "\n\nNO-HALLUCINATION RULE: If a field (especially salary_min, salary_max, "
                    "salary_currency, salary_period, company_name, role_title, locations, "
                    "contract_type, or application_deadline) is NOT explicitly mentioned in the "
                    "offer text, return null (or [] for lists). NEVER invent or estimate salary "
                    "or missing fields. Convert shorthand like '8-12k' or '10 tys.' to full "
                    "integers (8000, 12000, 10000)."
                )

                system_prompt = (
                    "You are an ATS Recruitment Assistant. Extract structured information from "
                    "the job posting and return JSON with: role_summary (concise 2-sentence "
                    "summary), must_have (list), nice_to_have (list), tech_stack (list of "
                    "specific tools/languages), benefits (list), experience_level "
                    "(Intern/Junior/Mid/Senior/Lead), work_model (remote/hybrid/onsite), "
                    "work_model_details (concise schedule max 10 words or null), "
                    "application_deadline (YYYY-MM-DD or null), company_name, role_title, "
                    "salary_min (integer or null), salary_max (integer or null), "
                    "salary_currency (PLN/EUR/USD/GBP or null), "
                    "salary_period (month/day/hour or null), "
                    "locations (list of office cities), "
                    "contract_type (B2B/UoP/UZ/UoD or null)."
                    f"{no_hallucination_rule}{work_model_prompt_block}{language_prompt_block}"
                )

                initial_model_info = (
                    f"Initial Work Model Tag: {job.work_model or 'Not specified'} "
                    f"({job.work_model_details or ''})"
                )
                existing_salary_info = ""
                if job.salary_min is not None or job.salary_max is not None:
                    sal_min_str = job.salary_min if job.salary_min is not None else "?"
                    sal_max_str = job.salary_max if job.salary_max is not None else "?"
                    existing_salary_info = (
                        f"\nKnown Salary: {sal_min_str} - {sal_max_str} "
                        f"{job.salary_currency or ''} / {job.salary_period or ''}".rstrip()
                    )
                existing_locations_info = (
                    f"\nKnown Locations: {', '.join(job.locations)}" if job.locations else ""
                )
                initial_tech_stack_info = (
                    "\nExplicit Portal Tech Stack:\n" + "\n".join(f"- {t}" for t in tech_stack_raw)
                    if tech_stack_raw
                    else ""
                )
                reqs_block = (
                    "\nRequirements:\n" + "\n".join(f"- {r}" for r in requirements_raw[:15])
                    if requirements_raw
                    else ""
                )

                user_prompt = (
                    f"Title: {title}\nCompany: {company}\n"
                    f"{initial_model_info}{existing_salary_info}{existing_locations_info}"
                    f"{initial_tech_stack_info}{reqs_block}\n\n"
                    f"Description:\n{compressed_desc}"
                )

                parsed_data = await llm_client.generate_json(
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    fallback_data=None,
                    enable_thinking=False,
                    task="job_parsing",
                    response_schema=JobParsingLLMOutput.model_json_schema(),
                    max_tokens=1024,
                    temperature=0.1,
                )

                if not isinstance(parsed_data, dict):
                    raise RuntimeError("Model AI zwrócił pustą lub niepoprawną odpowiedź")

                ai_out = JobParsingLLMOutput.model_validate(_coerce_llm_list_fields(parsed_data))

                final_tech = _merge_tech_stack_case_insensitive(
                    tech_stack_raw,
                    ai_out.tech_stack,
                    heuristic.tech_stack,
                )
                structured = StructuredJobData(
                    role_summary=ai_out.role_summary,
                    must_have=ai_out.must_have or heuristic.must_have,
                    nice_to_have=ai_out.nice_to_have or heuristic.nice_to_have,
                    tech_stack=final_tech,
                    benefits=ai_out.benefits or heuristic.benefits,
                    experience_level=ai_out.experience_level or heuristic.experience_level,
                )

                if not job.company_name and ai_out.company_name:
                    job.company_name = ai_out.company_name
                if not job.role_title and ai_out.role_title:
                    job.role_title = ai_out.role_title
                if not job.locations and ai_out.locations:
                    job.locations = ai_out.locations
                if not job.contract_type and ai_out.contract_type:
                    job.contract_type = (
                        detect_contract_type(ai_out.contract_type, None, "") or ai_out.contract_type
                    )

                if job.salary_min is None and job.salary_max is None:
                    if ai_out.salary_min is not None or ai_out.salary_max is not None:
                        job.salary_min = ai_out.salary_min
                        job.salary_max = ai_out.salary_max
                        if ai_out.salary_currency:
                            job.salary_currency = ai_out.salary_currency
                        if ai_out.salary_period:
                            job.salary_period = ai_out.salary_period
                    elif heuristic.salary_min is not None or heuristic.salary_max is not None:
                        job.salary_min = heuristic.salary_min
                        job.salary_max = heuristic.salary_max
                        if heuristic.salary_currency:
                            job.salary_currency = heuristic.salary_currency
                        if heuristic.salary_period:
                            job.salary_period = heuristic.salary_period

                if ai_out.work_model:
                    job.work_model = ai_out.work_model
                elif heuristic.work_model:
                    job.work_model = heuristic.work_model

                if ai_out.work_model_details:
                    job.work_model_details = sanitize_work_model_details(ai_out.work_model_details)
                elif heuristic.work_model_details and job.work_model == "hybrid":
                    job.work_model_details = heuristic.work_model_details
                elif job.work_model_details:
                    job.work_model_details = sanitize_work_model_details(job.work_model_details)

                if not job.application_deadline and ai_out.application_deadline:
                    try:
                        d_str = ai_out.application_deadline.strip()
                        job.application_deadline = datetime.strptime(d_str[:10], "%Y-%m-%d").date()
                    except (ValueError, TypeError):
                        pass

            if not job.application_deadline and raw_payload.get("application_deadline"):
                try:
                    d_str = str(raw_payload["application_deadline"]).strip()
                    job.application_deadline = datetime.strptime(d_str[:10], "%Y-%m-%d").date()
                except (ValueError, TypeError):
                    pass

            job.structured_data = structured.model_dump(mode="json")
            target_status = original_status if original_status in POST_APP_STATUSES else "ready"
            job.status = target_status
            job.error_message = None

            await session.commit()
            await session.refresh(job)
            await events_broadcaster.broadcast(
                "job_updated",
                RealtimeEventPayload(
                    job_id=job.id,
                    role_title=job.role_title,
                    company_name=job.company_name,
                    status=job.status,
                    message="Pomyślnie przetworzono ofertę",
                ),
            )
            logger.info(
                "Successfully normalized job offer %s to status '%s' via %s mode",
                job.id,
                target_status,
                mode,
            )

        except Exception as err:
            logger.warning("Parsing job offer %s failed: %s", getattr(job, "id", "unknown"), err)
            try:
                await session.rollback()
                job.status = (
                    original_status if original_status in POST_APP_STATUSES else "failed_parsing"
                )
                job.error_message = str(err)
                await session.commit()
                await session.refresh(job)
                await events_broadcaster.broadcast(
                    "job_updated",
                    RealtimeEventPayload(
                        job_id=job.id,
                        role_title=job.role_title,
                        company_name=job.company_name,
                        status=job.status,
                        message=str(err),
                    ),
                )
            except Exception as commit_err:
                await session.rollback()
                logger.error(
                    "Failed to commit failed_parsing status for job %s: %s",
                    getattr(job, "id", "unknown"),
                    commit_err,
                )


# Singleton background queue worker instance
job_parser_worker = JobParserWorker()


async def reparse_job_by_id(
    job_id: UUID,
    session: AsyncSession,
    mode: str = "ai",
) -> JobOffer:
    """Trigger manual re-parsing for a specific job offer serialized through the worker lock."""
    stmt = select(JobOffer).where(JobOffer.id == job_id)
    result = await session.execute(stmt)
    job = result.scalar_one_or_none()

    if not job:
        raise ValueError(f"Job offer {job_id} not found")

    if job_parser_worker._parse_lock.locked():
        await events_broadcaster.broadcast(
            "job_updated",
            RealtimeEventPayload(
                job_id=job.id,
                role_title=job.role_title,
                company_name=job.company_name,
                status=job.status,
                message="Oczekuje w kolejce parsowania",
            ),
        )

    async with job_parser_worker._parse_lock:
        stmt_refresh = (
            select(JobOffer).where(JobOffer.id == job_id).execution_options(populate_existing=True)
        )
        res_refresh = await session.execute(stmt_refresh)
        job = res_refresh.scalar_one_or_none()
        if not job:
            raise ValueError(f"Job offer {job_id} not found")

        original_status = job.status
        if original_status not in POST_APP_STATUSES:
            job.status = "parsing"
        job.error_message = None
        await session.commit()
        await events_broadcaster.broadcast(
            "job_updated",
            RealtimeEventPayload(
                job_id=job.id,
                role_title=job.role_title,
                company_name=job.company_name,
                status=job.status,
                message="Rozpoczęto ponowną analizę oferty",
            ),
        )

        await job_parser_worker.parse_job(
            session,
            job,
            mode=mode,
            original_status=original_status,
        )
        return job
