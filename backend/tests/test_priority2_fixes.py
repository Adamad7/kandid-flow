"""Tests for Priority 2 backend fixes: job_state_service, timezone, events, and inbox."""

import asyncio
import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, date, datetime, timedelta
from unittest.mock import MagicMock, patch
from zoneinfo import ZoneInfo

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_app_today, settings
from app.database import get_db_session
from app.main import app
from app.models.event import RecruitmentEvent
from app.models.job import JobOffer
from app.services.events_broadcaster import events_broadcaster
from app.services.job_parser import auto_archive_expired_jobs
from tests.conftest import override_get_db_session, test_session_factory


def _make_job(url: str, **kwargs: object) -> JobOffer:
    """Create a JobOffer ORM instance with minimal valid raw_payload."""
    portal = str(kwargs.pop("source_portal", "justjoin"))
    raw_payload = kwargs.pop(
        "raw_payload",
        {
            "source_url": url,
            "source_portal": portal,
            "title": kwargs.get("role_title", "Backend Engineer"),
            "company": kwargs.get("company_name", "TestCorp"),
        },
    )
    return JobOffer(
        source_url=url,
        source_portal=portal,
        raw_payload=raw_payload,
        **kwargs,  # type: ignore[arg-type]
    )


@pytest.mark.asyncio
async def test_manual_parsing_status_rejected(async_client: httpx.AsyncClient) -> None:
    """PATCH /jobs/{id} and POST /jobs/batch/status must reject status='parsing'."""
    job = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-parsing-{uuid.uuid4()}",
        company_name="ParsingGuard",
        role_title="Python Dev",
        status="ready",
    )
    async with test_session_factory() as session:
        session.add(job)
        await session.commit()
        job_id = job.id

    try:
        patch_res = await async_client.patch(
            f"/api/v1/jobs/{job_id}",
            json={"status": "parsing"},
        )
        assert patch_res.status_code == 400
        assert "parsing" in patch_res.json()["detail"]

        batch_res = await async_client.post(
            "/api/v1/jobs/batch/status",
            json={"job_ids": [str(job_id)], "status": "parsing"},
        )
        assert batch_res.status_code == 400
        assert "parsing" in batch_res.json()["detail"]
    finally:
        await async_client.delete(f"/api/v1/jobs/{job_id}")


@pytest.mark.asyncio
async def test_batch_status_applied_creates_events_and_inbox_notifies(
    async_client: httpx.AsyncClient,
) -> None:
    """Batch status='applied' creates submission events; status='inbox' wakes worker."""
    job1 = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-batch1-{uuid.uuid4()}",
        company_name="BatchCorp 1",
        role_title="Role 1",
        status="ready",
    )
    job2 = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-batch2-{uuid.uuid4()}",
        company_name="BatchCorp 2",
        role_title="Role 2",
        status="failed_parsing",
    )
    async with test_session_factory() as session:
        session.add_all([job1, job2])
        await session.commit()
        id1, id2 = job1.id, job2.id

    try:
        res_applied = await async_client.post(
            "/api/v1/jobs/batch/status",
            json={"job_ids": [str(id1), str(id2)], "status": "applied"},
        )
        assert res_applied.status_code == 200
        assert res_applied.json()["affected_count"] == 2

        # Batch applied sets applied_at without creating synthetic recruitment events
        async with test_session_factory() as session:
            jobs_res = await session.execute(select(JobOffer).where(JobOffer.id.in_([id1, id2])))
            updated_jobs = list(jobs_res.scalars().all())
            assert all(j.applied_at is not None for j in updated_jobs)

            ev_res = await session.execute(
                select(RecruitmentEvent).where(RecruitmentEvent.job_offer_id.in_([id1, id2]))
            )
            assert list(ev_res.scalars().all()) == []

        # Setting status='inbox' via batch and single PATCH notifies parser worker
        with patch("app.api.v1.jobs.job_parser_worker.notify", new_callable=MagicMock) as mock_n:
            res_inbox_batch = await async_client.post(
                "/api/v1/jobs/batch/status",
                json={"job_ids": [str(id1)], "status": "inbox"},
            )
            assert res_inbox_batch.status_code == 200
            assert mock_n.call_count == 1

            res_inbox_single = await async_client.patch(
                f"/api/v1/jobs/{id2}",
                json={"status": "inbox"},
            )
            assert res_inbox_single.status_code == 200
            assert mock_n.call_count == 2
    finally:
        await async_client.post(
            "/api/v1/jobs/batch/delete",
            json={"job_ids": [str(id1), str(id2)]},
        )


@pytest.mark.asyncio
async def test_events_create_minimal_auto_progression_and_sse(
    async_client: httpx.AsyncClient,
) -> None:
    """Creating interview/task events advances applied->interview and emits single job_updated."""
    now = datetime.now(UTC)
    applied_job = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-adv1-{uuid.uuid4()}",
        company_name="AdvanceCorp",
        role_title="Senior Python Dev",
        status="applied",
        applied_at=now,
    )
    ready_job = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-adv2-{uuid.uuid4()}",
        company_name="ReadyCorp",
        role_title="Ready Engineer",
        status="ready",
    )
    async with test_session_factory() as session:
        session.add_all([applied_job, ready_job])
        await session.commit()
        applied_id = applied_job.id
        ready_id = ready_job.id

    queue = events_broadcaster.subscribe()
    try:
        # 1. interview on applied job -> interview + single SSE job_updated
        ev_int = await async_client.post(
            "/api/v1/events",
            json={
                "job_offer_id": str(applied_id),
                "event_type": "interview",
                "title": "Rozmowa HR",
                "scheduled_at": (now + timedelta(days=2)).isoformat(),
            },
        )
        assert ev_int.status_code == 201
        ev_int_id = ev_int.json()["id"]

        sse1 = await asyncio.wait_for(queue.get(), timeout=2.0)
        assert sse1.event == "job_updated"
        assert str(sse1.payload.job_id) == str(applied_id)
        assert sse1.payload.status == "interview"
        assert queue.empty()

        job_res = await async_client.get(f"/api/v1/jobs/{applied_id}")
        assert job_res.status_code == 200
        assert job_res.json()["status"] == "interview"

        # 2. PATCH and DELETE do NOT alter job.status or applied_at
        patch_res = await async_client.patch(
            f"/api/v1/events/{ev_int_id}",
            json={"event_type": "other"},
        )
        assert patch_res.status_code == 200
        sse_patch = await asyncio.wait_for(queue.get(), timeout=2.0)
        assert sse_patch.event == "job_updated"

        del_res = await async_client.delete(f"/api/v1/events/{ev_int_id}")
        assert del_res.status_code == 204
        sse_del = await asyncio.wait_for(queue.get(), timeout=2.0)
        assert sse_del.event == "job_updated"

        job_after = await async_client.get(f"/api/v1/jobs/{applied_id}")
        assert job_after.json()["status"] == "interview"
        assert job_after.json()["applied_at"] is not None

        # 3. interview on ready job keeps status='ready'
        ev_ready = await async_client.post(
            "/api/v1/events",
            json={
                "job_offer_id": str(ready_id),
                "event_type": "interview",
                "title": "Wstępny telefon",
                "scheduled_at": (now + timedelta(days=1)).isoformat(),
            },
        )
        assert ev_ready.status_code == 201

        ready_res = await async_client.get(f"/api/v1/jobs/{ready_id}")
        assert ready_res.json()["status"] == "ready"
    finally:
        events_broadcaster.unsubscribe(queue)
        await async_client.post(
            "/api/v1/jobs/batch/delete",
            json={"job_ids": [str(applied_id), str(ready_id)]},
        )


@pytest.mark.asyncio
async def test_list_events_active_jobs_only_filter(async_client: httpx.AsyncClient) -> None:
    """GET /events?active_jobs_only=true excludes archived and rejected job offers."""
    early_dt = datetime(2020, 1, 1, tzinfo=UTC)
    active_job = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-act-{uuid.uuid4()}",
        company_name="ActiveCo",
        role_title="Active Role",
        status="applied",
    )
    archived_job = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-arch-{uuid.uuid4()}",
        company_name="ArchivedCo",
        role_title="Archived Role",
        status="archived",
    )
    rejected_job = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-rej-{uuid.uuid4()}",
        company_name="RejectedCo",
        role_title="Rejected Role",
        status="rejected",
    )
    async with test_session_factory() as session:
        session.add_all([active_job, archived_job, rejected_job])
        await session.commit()
        active_id, archived_id, rejected_id = active_job.id, archived_job.id, rejected_job.id

        ev_active = RecruitmentEvent(
            job_offer_id=active_id,
            event_type="interview",
            title="Active Event",
            scheduled_at=early_dt,
        )
        ev_archived = RecruitmentEvent(
            job_offer_id=archived_id,
            event_type="interview",
            title="Archived Event",
            scheduled_at=early_dt,
        )
        ev_rejected = RecruitmentEvent(
            job_offer_id=rejected_id,
            event_type="interview",
            title="Rejected Event",
            scheduled_at=early_dt,
        )
        session.add_all([ev_active, ev_archived, ev_rejected])
        await session.commit()
        ev_active_id = str(ev_active.id)
        ev_archived_id = str(ev_archived.id)
        ev_rejected_id = str(ev_rejected.id)

    try:
        res_all = await async_client.get("/api/v1/events?limit=200")
        assert res_all.status_code == 200
        all_ids = {item["id"] for item in res_all.json()}
        assert ev_active_id in all_ids
        assert ev_archived_id in all_ids
        assert ev_rejected_id in all_ids

        res_active = await async_client.get("/api/v1/events?active_jobs_only=true&limit=200")
        assert res_active.status_code == 200
        active_ids = {item["id"] for item in res_active.json()}
        assert ev_active_id in active_ids
        assert ev_archived_id not in active_ids
        assert ev_rejected_id not in active_ids
    finally:
        await async_client.post(
            "/api/v1/jobs/batch/delete",
            json={"job_ids": [str(active_id), str(archived_id), str(rejected_id)]},
        )


@pytest.mark.asyncio
async def test_auto_archive_excludes_parsing_and_respects_app_timezone() -> None:
    """auto_archive_expired_jobs skips 'parsing' offers and uses APP_TIMEZONE date."""
    # Fixed instant: 2026-06-01 23:30 UTC -> 2026-06-02 01:30 in Europe/Warsaw (CEST)
    fixed_utc_now = datetime(2026, 6, 1, 23, 30, tzinfo=UTC)

    class _FakeDateTime:
        @staticmethod
        def now(tz: object = None) -> datetime:
            if tz is None:
                return fixed_utc_now
            return fixed_utc_now.astimezone(tz)  # type: ignore[arg-type]

    job_parsing = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-arch-parse-{uuid.uuid4()}",
        company_name="ParsingCo",
        role_title="Parsing Dev",
        status="parsing",
        application_deadline=date(2026, 5, 30),
    )
    job_edge_deadline = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-arch-tz-{uuid.uuid4()}",
        company_name="TimezoneCo",
        role_title="TZ Dev",
        status="ready",
        application_deadline=date(2026, 6, 1),
    )

    async with test_session_factory() as session:
        session.add_all([job_parsing, job_edge_deadline])
        await session.commit()
        parsing_id = job_parsing.id
        edge_id = job_edge_deadline.id

    try:
        with patch("app.config.datetime", _FakeDateTime):
            # 1. Invalid timezone falls back to UTC (2026-06-01 -> edge_deadline NOT expired)
            with patch.object(settings, "APP_TIMEZONE", "Invalid/Zone"):
                assert get_app_today() == date(2026, 6, 1)
                async with test_session_factory() as session:
                    archived_utc = await auto_archive_expired_jobs(session)
                assert parsing_id not in archived_utc
                assert edge_id not in archived_utc

            # 2. Europe/Warsaw (2026-06-02 -> edge_deadline 2026-06-01 IS expired; parsing skipped)
            with patch.object(settings, "APP_TIMEZONE", "Europe/Warsaw"):
                assert get_app_today() == fixed_utc_now.astimezone(ZoneInfo("Europe/Warsaw")).date()
                async with test_session_factory() as session:
                    archived_pl = await auto_archive_expired_jobs(session)
                assert parsing_id not in archived_pl
                assert edge_id in archived_pl

        async with test_session_factory() as session:
            db_parsing = await session.get(JobOffer, parsing_id)
            db_edge = await session.get(JobOffer, edge_id)
            assert db_parsing is not None and db_parsing.status == "parsing"
            assert db_edge is not None and db_edge.status == "archived"
    finally:
        async with test_session_factory() as session:
            for jid in (parsing_id, edge_id):
                obj = await session.get(JobOffer, jid)
                if obj is not None:
                    await session.delete(obj)
            await session.commit()


@pytest.mark.asyncio
async def test_inbox_reingest_preserves_rating_resets_failed_parsing_and_prioritizes_active(
    async_client: httpx.AsyncClient,
) -> None:
    """Verify rating preservation, failed_parsing->inbox reset+notify, and active dup priority."""
    headers = {"Authorization": f"Bearer {settings.EXTENSION_API_TOKEN}"}
    unique_id = uuid.uuid4()
    url_failed = f"https://justjoin.it/offers/pytest-p2-reingest-{unique_id}"

    failed_job = _make_job(
        url=url_failed,
        company_name="ReingestCo",
        role_title="Python Dev",
        status="failed_parsing",
        error_message="Previous timeout",
        rating=4,
    )
    archived_dup = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-dup-arch-{unique_id}",
        company_name=f"DupCorp-{unique_id}",
        role_title="Shared Role",
        status="archived",
    )
    active_dup = _make_job(
        url=f"https://justjoin.it/offers/pytest-p2-dup-act-{unique_id}",
        company_name=f"DupCorp-{unique_id}",
        role_title="Shared Role",
        status="ready",
    )

    async with test_session_factory() as session:
        session.add_all([failed_job, archived_dup, active_dup])
        await session.commit()
        failed_id = failed_job.id
        archived_id = archived_dup.id
        active_id = active_dup.id

    try:
        # 1. Reingest failed_parsing with default rating=1 -> preserves rating=4, resets to inbox
        with patch("app.api.v1.inbox.job_parser_worker.notify", new_callable=MagicMock) as mock_n:
            res1 = await async_client.post(
                "/api/v1/inbox",
                headers=headers,
                json={
                    "source_url": url_failed,
                    "source_portal": "justjoin",
                    "title": "Python Dev",
                    "company": "ReingestCo",
                    "description_text": "Python, FastAPI, B2B contract.",
                    "rating": 1,
                },
            )
            assert res1.status_code == 201
            assert res1.json()["status"] == "inbox"
            mock_n.assert_called_once()

        async with test_session_factory() as session:
            refreshed = await session.get(JobOffer, failed_id)
            assert refreshed is not None
            assert refreshed.rating == 4
            assert refreshed.status == "inbox"
            assert refreshed.error_message is None
            assert refreshed.contract_type == "B2B"

        # 2. Explicit rating > 1 updates existing rating
        res2 = await async_client.post(
            "/api/v1/inbox",
            headers=headers,
            json={
                "source_url": url_failed,
                "source_portal": "justjoin",
                "title": "Python Dev",
                "company": "ReingestCo",
                "rating": 5,
            },
        )
        assert res2.status_code == 201
        async with test_session_factory() as session:
            refreshed2 = await session.get(JobOffer, failed_id)
            assert refreshed2 is not None
            assert refreshed2.rating == 5

        # 3. Duplicate check prioritizes active offer over archived offer
        check_res = await async_client.get(
            "/api/v1/inbox/check",
            headers=headers,
            params={"title": "Shared Role", "company": f"DupCorp-{unique_id}"},
        )
        assert check_res.status_code == 200
        assert check_res.json()["exists"] is True
        assert check_res.json()["job_id"] == str(active_id)
    finally:
        await async_client.post(
            "/api/v1/jobs/batch/delete",
            json={"job_ids": [str(failed_id), str(archived_id), str(active_id)]},
        )


@pytest.mark.asyncio
async def test_inbox_handles_concurrent_integrity_error_gracefully(
    async_client: httpx.AsyncClient,
) -> None:
    """Concurrent POST /inbox duplicate hitting IntegrityError updates instead of HTTP 500."""
    headers = {"Authorization": f"Bearer {settings.EXTENSION_API_TOKEN}"}
    canonical_url = f"https://justjoin.it/offers/pytest-p2-race-{uuid.uuid4()}"

    async def racing_get_db_session() -> AsyncGenerator[AsyncSession, None]:
        async with test_session_factory() as session:
            original_commit = session.commit
            race_triggered = False

            async def _commit_with_race() -> None:
                nonlocal race_triggered
                if not race_triggered:
                    race_triggered = True
                    async with test_session_factory() as other:
                        other.add(
                            JobOffer(
                                source_url=canonical_url,
                                source_portal="justjoin",
                                company_name="RaceCorp",
                                role_title="Race Engineer",
                                status="failed_parsing",
                                error_message="Transient",
                                rating=4,
                                raw_payload={
                                    "source_url": canonical_url,
                                    "source_portal": "justjoin",
                                },
                            )
                        )
                        await other.commit()
                await original_commit()

            session.commit = _commit_with_race  # type: ignore[method-assign]
            try:
                yield session
            finally:
                await session.close()

    app.dependency_overrides[get_db_session] = racing_get_db_session
    created_id: str | None = None
    try:
        with patch("app.api.v1.inbox.job_parser_worker.notify", new_callable=MagicMock) as mock_n:
            res = await async_client.post(
                "/api/v1/inbox",
                headers=headers,
                json={
                    "source_url": canonical_url,
                    "source_portal": "justjoin",
                    "title": "Race Engineer",
                    "company": "RaceCorp",
                    "notes": "Updated on conflict",
                    "rating": 1,
                },
            )
            assert res.status_code == 201
            body = res.json()
            created_id = body["id"]
            assert body["status"] == "inbox"
            mock_n.assert_called_once()

        async with test_session_factory() as session:
            db_job = await session.get(JobOffer, uuid.UUID(created_id))
            assert db_job is not None
            assert db_job.rating == 4
            assert db_job.notes == "Updated on conflict"
            assert db_job.error_message is None
    finally:
        app.dependency_overrides[get_db_session] = override_get_db_session
        if created_id:
            await async_client.delete(f"/api/v1/jobs/{created_id}")
