"""Tests for Priority 1 backend fixes: analytics, reparse status/race, and file cleanup."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from sqlalchemy import event

from app.models.event import RecruitmentEvent
from app.models.job import JobOffer
from app.services.analytics_service import AnalyticsService
from app.services.attachment_service import AttachmentService
from app.services.events_broadcaster import events_broadcaster
from app.services.job_parser import job_parser_worker, reparse_job_by_id
from tests.conftest import test_engine, test_session_factory


class _FakeScalars:
    def __init__(self, items: list[Any]) -> None:
        self._items = items

    def all(self) -> list[Any]:
        return self._items


class _FakeExecuteResult:
    def __init__(self, items: list[Any]) -> None:
        self._items = items

    def scalars(self) -> _FakeScalars:
        return _FakeScalars(self._items)


@pytest.mark.asyncio
async def test_analytics_overview_load_only_skips_jsonb_columns() -> None:
    """Verify AnalyticsService.get_overview uses load_only and omits raw_payload/structured_data."""
    executed_sql: list[str] = []

    def _capture_sql(
        conn: Any,
        cursor: Any,
        statement: str,
        parameters: Any,
        context: Any,
        executemany: bool,
    ) -> None:
        executed_sql.append(statement)

    sync_engine = test_engine.sync_engine
    event.listen(sync_engine, "before_cursor_execute", _capture_sql)
    try:
        async with test_session_factory() as session:
            await AnalyticsService.get_overview(session)
    finally:
        event.remove(sync_engine, "before_cursor_execute", _capture_sql)

    job_queries = [sql for sql in executed_sql if "FROM job_offers" in sql]
    assert len(job_queries) == 1
    assert "raw_payload" not in job_queries[0]
    assert "structured_data" not in job_queries[0]


@pytest.mark.asyncio
async def test_analytics_overview_metrics_logic_with_submission_and_rejected_cases() -> None:
    """Verify submission event, ready->rejected exclusion, and interview event tracking."""
    now = datetime.now(UTC)

    job_applied_interview = JobOffer(
        id=uuid.uuid4(),
        source_url=f"https://justjoin.it/offers/pytest-a1-{uuid.uuid4()}",
        source_portal="justjoin",
        company_name="Alpha",
        role_title="Backend Dev",
        status="applied",
        work_model="remote",
        applied_at=now - timedelta(days=10),
        created_at=now - timedelta(days=12),
        updated_at=now - timedelta(days=10),
    )
    job_ready_rejected = JobOffer(
        id=uuid.uuid4(),
        source_url=f"https://justjoin.it/offers/pytest-a2-{uuid.uuid4()}",
        source_portal="justjoin",
        company_name="Beta",
        role_title="DevOps",
        status="rejected",
        work_model="hybrid",
        applied_at=None,
        created_at=now - timedelta(days=8),
        updated_at=now - timedelta(days=7),
    )
    job_rejected_after_interview = JobOffer(
        id=uuid.uuid4(),
        source_url=f"https://pracuj.pl/praca/pytest-a3-{uuid.uuid4()}",
        source_portal="pracuj",
        company_name="Gamma",
        role_title="Platform Eng",
        status="rejected",
        work_model="onsite",
        applied_at=now - timedelta(days=12),
        created_at=now - timedelta(days=14),
        updated_at=now - timedelta(days=2),
    )
    job_applied_only = JobOffer(
        id=uuid.uuid4(),
        source_url=f"https://pracuj.pl/praca/pytest-a4-{uuid.uuid4()}",
        source_portal="pracuj",
        company_name="Delta",
        role_title="SRE",
        status="applied",
        work_model="remote",
        applied_at=now - timedelta(days=5),
        created_at=now - timedelta(days=6),
        updated_at=now - timedelta(days=5),
    )

    events = [
        RecruitmentEvent(
            id=uuid.uuid4(),
            job_offer_id=job_applied_interview.id,
            event_type="application_submitted",
            title="Wysłano aplikację",
            scheduled_at=now - timedelta(days=10),
            is_completed=True,
        ),
        RecruitmentEvent(
            id=uuid.uuid4(),
            job_offer_id=job_applied_interview.id,
            event_type="hr_screening",
            title="Rozmowa HR",
            scheduled_at=now - timedelta(days=7),
            is_completed=True,
        ),
        RecruitmentEvent(
            id=uuid.uuid4(),
            job_offer_id=job_rejected_after_interview.id,
            event_type="application_submitted",
            title="Wysłano aplikację",
            scheduled_at=now - timedelta(days=12),
            is_completed=True,
        ),
        RecruitmentEvent(
            id=uuid.uuid4(),
            job_offer_id=job_rejected_after_interview.id,
            event_type="technical_interview",
            title="Rozmowa techniczna",
            scheduled_at=now - timedelta(days=6),
            is_completed=True,
        ),
        RecruitmentEvent(
            id=uuid.uuid4(),
            job_offer_id=job_applied_only.id,
            event_type="application_submitted",
            title="Wysłano aplikację",
            scheduled_at=now - timedelta(days=5),
            is_completed=True,
        ),
    ]

    fake_session = MagicMock()
    fake_session.execute = AsyncMock(
        side_effect=[
            _FakeExecuteResult(
                [
                    job_applied_interview,
                    job_ready_rejected,
                    job_rejected_after_interview,
                    job_applied_only,
                ]
            ),
            _FakeExecuteResult(events),
        ]
    )

    overview = await AnalyticsService.get_overview(fake_session)

    assert overview.total_offers == 4
    # Response days: (3.0 + 6.0) / 2 = 4.5; application_submitted (0.0) excluded
    assert overview.average_response_days == 4.5
    # Applied count for metrics: 3 (ready->rejected with applied_at=None excluded)
    funnel_map = {stage.stage: stage for stage in overview.funnel}
    assert funnel_map["applied"].count == 3
    assert funnel_map["interview"].count == 2
    assert overview.overall_response_rate == 66.7

    portals_map = {p.portal: p for p in overview.portals}
    assert portals_map["justjoin"].total_offers == 2
    assert portals_map["justjoin"].applied_count == 1
    assert portals_map["justjoin"].interview_count == 1
    assert portals_map["justjoin"].response_rate == 100.0

    assert portals_map["pracuj"].total_offers == 2
    assert portals_map["pracuj"].applied_count == 2
    assert portals_map["pracuj"].interview_count == 1
    assert portals_map["pracuj"].response_rate == 50.0


@pytest.mark.asyncio
async def test_analytics_overview_real_db_deltas() -> None:
    """Verify PostgreSQL integration deltas for ready->rejected and rejected-after-interview."""
    now = datetime.now(UTC)
    async with test_session_factory() as session:
        baseline = await AnalyticsService.get_overview(session)
        base_sent = next(s.count for s in baseline.funnel if s.stage == "applied")
        base_interview = next(s.count for s in baseline.funnel if s.stage == "interview")

        # 1. ready -> rejected without applied_at
        job_unapplied_rejected = JobOffer(
            source_url=f"https://justjoin.it/offers/pytest-db-rej-{uuid.uuid4()}",
            source_portal="justjoin",
            company_name="SkipCorp",
            role_title="Python Dev",
            status="rejected",
            applied_at=None,
        )
        # 2. rejected with applied_at and interview event
        job_interviewed_rejected = JobOffer(
            source_url=f"https://justjoin.it/offers/pytest-db-int-{uuid.uuid4()}",
            source_portal="justjoin",
            company_name="CountCorp",
            role_title="FastAPI Dev",
            status="rejected",
            applied_at=now - timedelta(days=8),
        )
        session.add_all([job_unapplied_rejected, job_interviewed_rejected])
        await session.flush()

        session.add(
            RecruitmentEvent(
                job_offer_id=job_interviewed_rejected.id,
                event_type="hr_screening",
                title="HR Screening",
                scheduled_at=now - timedelta(days=4),
                is_completed=True,
            )
        )
        await session.commit()

    async with test_session_factory() as session:
        updated = await AnalyticsService.get_overview(session)
        new_sent = next(s.count for s in updated.funnel if s.stage == "applied")
        new_interview = next(s.count for s in updated.funnel if s.stage == "interview")

        assert updated.total_offers == baseline.total_offers + 2
        assert updated.rejected_count == baseline.rejected_count + 2
        assert new_sent == base_sent + 1
        assert new_interview == base_interview + 1


@pytest.mark.asyncio
async def test_reparse_preserves_post_application_status_on_success_and_error() -> None:
    """Verify reparse_job_by_id preserves interview/applied status on both success and failure."""
    async with test_session_factory() as session:
        interview_job = JobOffer(
            source_url=f"https://justjoin.it/offers/pytest-postapp-ok-{uuid.uuid4()}",
            source_portal="justjoin",
            company_name="StageKeep Corp",
            role_title="Senior Engineer",
            status="interview",
            raw_payload={
                "source_url": "https://justjoin.it/offers/pytest-postapp-ok",
                "source_portal": "justjoin",
                "description_text": "Python, FastAPI, PostgreSQL.",
            },
        )
        applied_job = JobOffer(
            source_url=f"https://justjoin.it/offers/pytest-postapp-err-{uuid.uuid4()}",
            source_portal="justjoin",
            company_name="FailKeep Corp",
            role_title="Backend Engineer",
            status="applied",
            raw_payload={
                "source_url": "https://justjoin.it/offers/pytest-postapp-err",
                "source_portal": "justjoin",
                "description_text": "Python and Docker.",
            },
        )
        ready_job = JobOffer(
            source_url=f"https://justjoin.it/offers/pytest-ready-err-{uuid.uuid4()}",
            source_portal="justjoin",
            company_name="ReadyFail Corp",
            role_title="Go Engineer",
            status="ready",
            raw_payload={
                "source_url": "https://justjoin.it/offers/pytest-ready-err",
                "source_portal": "justjoin",
                "description_text": "Go and Kubernetes.",
            },
        )
        session.add_all([interview_job, applied_job, ready_job])
        await session.commit()
        interview_id = interview_job.id
        applied_id = applied_job.id
        ready_id = ready_job.id

    # 1. Success preserves 'interview'
    with patch(
        "app.services.job_parser.llm_client.generate_json",
        new_callable=AsyncMock,
        return_value={
            "role_summary": "Updated summary",
            "must_have": ["Python"],
            "nice_to_have": [],
            "tech_stack": ["Python"],
            "benefits": [],
            "experience_level": "Senior",
            "work_model": "remote",
        },
    ):
        async with test_session_factory() as session:
            res_ok = await reparse_job_by_id(interview_id, session, mode="ai")
            assert res_ok.status == "interview"
            assert res_ok.error_message is None
            assert res_ok.structured_data is not None
            assert res_ok.structured_data["role_summary"] == "Updated summary"

    # 2. Exception preserves 'applied' while saving error_message
    with patch(
        "app.services.job_parser.llm_client.generate_json",
        new_callable=AsyncMock,
        side_effect=RuntimeError("LLM timeout"),
    ):
        async with test_session_factory() as session:
            res_applied_err = await reparse_job_by_id(applied_id, session, mode="ai")
            assert res_applied_err.status == "applied"
            assert res_applied_err.error_message == "LLM timeout"

        async with test_session_factory() as session:
            res_ready_err = await reparse_job_by_id(ready_id, session, mode="ai")
            assert res_ready_err.status == "failed_parsing"
            assert res_ready_err.error_message == "LLM timeout"


@pytest.mark.asyncio
async def test_reparse_does_not_write_inbox_to_db_while_lock_held() -> None:
    """Verify waiting for _parse_lock broadcasts SSE hint without setting DB status='inbox'."""
    async with test_session_factory() as session:
        job = JobOffer(
            source_url=f"https://pracuj.pl/praca/pytest-no-inbox-{uuid.uuid4()}",
            source_portal="pracuj",
            company_name="LockRace Corp",
            role_title="Python Architect",
            status="interview",
            raw_payload={
                "source_url": "https://pracuj.pl/praca/pytest-no-inbox",
                "source_portal": "pracuj",
                "description_text": "Python, SQLAlchemy, PostgreSQL.",
            },
        )
        session.add(job)
        await session.commit()
        job_id = job.id

    queue = events_broadcaster.subscribe()
    try:
        with patch(
            "app.services.job_parser.llm_client.generate_json",
            new_callable=AsyncMock,
            return_value={
                "role_summary": "Done after lock",
                "must_have": ["Python"],
                "nice_to_have": [],
                "tech_stack": ["Python"],
                "benefits": [],
                "experience_level": "Senior",
                "work_model": "remote",
            },
        ):
            async with job_parser_worker._parse_lock:

                async def _run_reparse() -> JobOffer:
                    async with test_session_factory() as s:
                        return await reparse_job_by_id(job_id, s, mode="ai")

                task = asyncio.create_task(_run_reparse())
                await asyncio.sleep(0.05)

                # DB status must NOT have been changed to 'inbox' while waiting for lock
                async with test_session_factory() as check_session:
                    db_job = await check_session.get(JobOffer, job_id)
                    assert db_job is not None
                    assert db_job.status == "interview"

                # SSE queued notification must have been emitted
                queued_ev = await asyncio.wait_for(queue.get(), timeout=1.0)
                assert queued_ev.event == "job_updated"
                assert str(queued_ev.payload.job_id) == str(job_id)
                assert queued_ev.payload.message == "Oczekuje w kolejce parsowania"

            # Lock is now released; task can complete while patch remains active
            finished_job = await asyncio.wait_for(task, timeout=2.0)
            assert finished_job.status == "interview"
    finally:
        events_broadcaster.unsubscribe(queue)


@pytest.mark.asyncio
async def test_delete_and_batch_delete_cleanup_attachment_directories(
    async_client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Verify DELETE /jobs/{id} and POST /jobs/batch/delete remove disk attachment folders."""
    monkeypatch.setattr("app.services.attachment_service.STORAGE_ROOT", tmp_path)

    async with test_session_factory() as session:
        job1 = JobOffer(
            source_url=f"https://justjoin.it/offers/pytest-del1-{uuid.uuid4()}",
            source_portal="justjoin",
            company_name="Del1",
            role_title="Dev 1",
            status="ready",
        )
        job2 = JobOffer(
            source_url=f"https://justjoin.it/offers/pytest-del2-{uuid.uuid4()}",
            source_portal="justjoin",
            company_name="Del2",
            role_title="Dev 2",
            status="ready",
        )
        job3 = JobOffer(
            source_url=f"https://justjoin.it/offers/pytest-del3-{uuid.uuid4()}",
            source_portal="justjoin",
            company_name="Del3",
            role_title="Dev 3",
            status="ready",
        )
        session.add_all([job1, job2, job3])
        await session.commit()
        id1, id2, id3 = job1.id, job2.id, job3.id

    for jid in (id1, id2, id3):
        jdir = tmp_path / str(jid)
        jdir.mkdir(parents=True, exist_ok=True)
        (jdir / "cv.pdf").write_bytes(b"%PDF-1.4 test")

    # 1. Single delete removes only job1 directory
    del_res = await async_client.delete(f"/api/v1/jobs/{id1}")
    assert del_res.status_code == 204
    assert not (tmp_path / str(id1)).exists()
    assert (tmp_path / str(id2)).exists()
    assert (tmp_path / str(id3)).exists()

    # 2. Batch delete removes job2 and job3 directories
    batch_res = await async_client.post(
        "/api/v1/jobs/batch/delete",
        json={"job_ids": [str(id2), str(id3)]},
    )
    assert batch_res.status_code == 200
    assert batch_res.json()["affected_count"] == 2
    assert not (tmp_path / str(id2)).exists()
    assert not (tmp_path / str(id3)).exists()

    # 3. Missing directories are ignored cleanly without raising
    AttachmentService.cleanup_job_files([uuid.uuid4()])
