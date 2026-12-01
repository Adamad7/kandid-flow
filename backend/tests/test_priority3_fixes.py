"""Tests for Priority 3 backend fixes: indexes, constraints, deferred raw_payload, batch SSE."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import event, select
from sqlalchemy.exc import IntegrityError

from app.models.job import JobOffer
from app.services.events_broadcaster import events_broadcaster
from tests.conftest import test_engine, test_session_factory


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
            "description_text": "Large raw description payload for audit.",
        },
    )
    return JobOffer(
        source_url=url,
        source_portal=portal,
        raw_payload=raw_payload,
        **kwargs,  # type: ignore[arg-type]
    )


@pytest.mark.asyncio
async def test_list_jobs_defers_and_omits_raw_payload_while_detail_includes_it(
    async_client: httpx.AsyncClient,
) -> None:
    """GET /api/v1/jobs defers and omits raw_payload; GET /api/v1/jobs/{id} includes it."""
    url = f"https://justjoin.it/offers/pytest-p3-defer-{uuid.uuid4()}"
    job = _make_job(
        url=url,
        company_name="DeferCorp",
        role_title="Senior Python Dev",
        status="ready",
    )
    async with test_session_factory() as session:
        session.add(job)
        await session.commit()
        job_id = job.id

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
        list_res = await async_client.get("/api/v1/jobs?limit=200")
    finally:
        event.remove(sync_engine, "before_cursor_execute", _capture_sql)

    assert list_res.status_code == 200
    items = list_res.json()
    matched = next((item for item in items if item["id"] == str(job_id)), None)
    assert matched is not None
    assert "raw_payload" not in matched
    assert matched["company_name"] == "DeferCorp"

    job_queries = [sql for sql in executed_sql if "FROM job_offers" in sql]
    assert len(job_queries) == 1
    assert "raw_payload" not in job_queries[0]

    detail_res = await async_client.get(f"/api/v1/jobs/{job_id}")
    assert detail_res.status_code == 200
    detail_data = detail_res.json()
    assert "raw_payload" in detail_data
    assert detail_data["raw_payload"]["source_url"] == url
    assert detail_data["raw_payload"]["description_text"] == (
        "Large raw description payload for audit."
    )


@pytest.mark.asyncio
async def test_list_jobs_is_readonly_and_does_not_auto_archive(
    async_client: httpx.AsyncClient,
) -> None:
    """GET /api/v1/jobs must not run auto-archiving or mutate expired rows."""
    today = datetime.now(UTC).date()
    expired_job = _make_job(
        url=f"https://justjoin.it/offers/pytest-p3-readonly-{uuid.uuid4()}",
        company_name="ReadOnlyCorp",
        role_title="Expired Offer",
        status="ready",
        application_deadline=today - timedelta(days=5),
        applied_at=None,
    )
    async with test_session_factory() as session:
        session.add(expired_job)
        await session.commit()
        job_id = expired_job.id

    res = await async_client.get("/api/v1/jobs?limit=200")
    assert res.status_code == 200
    matched = next((item for item in res.json() if item["id"] == str(job_id)), None)
    assert matched is not None
    assert matched["status"] == "ready"

    async with test_session_factory() as session:
        refreshed = await session.execute(select(JobOffer).where(JobOffer.id == job_id))
        db_job = refreshed.scalar_one()
        assert db_job.status == "ready"


@pytest.mark.asyncio
async def test_batch_status_and_delete_emit_single_sse_event(
    async_client: httpx.AsyncClient,
) -> None:
    """Batch status update and batch delete emit 1 aggregate SSE event with job_ids."""
    job1 = _make_job(
        url=f"https://justjoin.it/offers/pytest-p3-batch1-{uuid.uuid4()}",
        company_name="BatchSSECorp",
        role_title="Role 1",
        status="ready",
    )
    job2 = _make_job(
        url=f"https://justjoin.it/offers/pytest-p3-batch2-{uuid.uuid4()}",
        company_name="BatchSSECorp",
        role_title="Role 2",
        status="ready",
    )
    async with test_session_factory() as session:
        session.add_all([job1, job2])
        await session.commit()
        id1, id2 = job1.id, job2.id

    queue = events_broadcaster.subscribe()
    try:
        # 1. Batch status update -> single jobs_batch_updated event
        status_res = await async_client.post(
            "/api/v1/jobs/batch/status",
            json={"job_ids": [str(id1), str(id2)], "status": "interview"},
        )
        assert status_res.status_code == 200
        assert status_res.json()["affected_count"] == 2

        ev_status = await asyncio.wait_for(queue.get(), timeout=1.0)
        assert ev_status.event == "jobs_batch_updated"
        assert ev_status.payload.job_ids is not None
        assert set(ev_status.payload.job_ids) == {id1, id2}
        assert ev_status.payload.status == "interview"
        assert ev_status.payload.message == "Masowo zaktualizowano statusy ofert"
        assert queue.empty()

        # 2. Batch update for non-existent IDs -> no SSE event
        ghost_res = await async_client.post(
            "/api/v1/jobs/batch/status",
            json={"job_ids": [str(uuid.uuid4())], "status": "offer"},
        )
        assert ghost_res.status_code == 200
        assert ghost_res.json()["affected_count"] == 0
        await asyncio.sleep(0.05)
        assert queue.empty()

        # 3. Batch delete -> single jobs_batch_deleted event
        del_res = await async_client.post(
            "/api/v1/jobs/batch/delete",
            json={"job_ids": [str(id1), str(id2)]},
        )
        assert del_res.status_code == 200
        assert del_res.json()["affected_count"] == 2

        ev_del = await asyncio.wait_for(queue.get(), timeout=1.0)
        assert ev_del.event == "jobs_batch_deleted"
        assert ev_del.payload.job_ids is not None
        assert set(ev_del.payload.job_ids) == {id1, id2}
        assert ev_del.payload.message == "Masowo usunięto oferty"
        assert queue.empty()
    finally:
        events_broadcaster.unsubscribe(queue)


@pytest.mark.asyncio
async def test_job_offers_db_check_constraints() -> None:
    """PostgreSQL CHECK constraints reject out-of-range ratings and invalid statuses."""
    # 1. rating = 0 violates ck_job_offers_rating_range
    async with test_session_factory() as session:
        bad_rating_low = _make_job(
            url=f"https://justjoin.it/offers/pytest-p3-ck-low-{uuid.uuid4()}",
            rating=0,
        )
        session.add(bad_rating_low)
        with pytest.raises(IntegrityError) as exc_low:
            await session.commit()
        assert "ck_job_offers_rating_range" in str(exc_low.value)
        await session.rollback()

    # 2. rating = 6 violates ck_job_offers_rating_range
    async with test_session_factory() as session:
        bad_rating_high = _make_job(
            url=f"https://justjoin.it/offers/pytest-p3-ck-high-{uuid.uuid4()}",
            rating=6,
        )
        session.add(bad_rating_high)
        with pytest.raises(IntegrityError) as exc_high:
            await session.commit()
        assert "ck_job_offers_rating_range" in str(exc_high.value)
        await session.rollback()

    # 3. Invalid status violates ck_job_offers_status_valid
    async with test_session_factory() as session:
        bad_status = _make_job(
            url=f"https://justjoin.it/offers/pytest-p3-ck-status-{uuid.uuid4()}",
            status="not_a_valid_status",
        )
        session.add(bad_status)
        with pytest.raises(IntegrityError) as exc_status:
            await session.commit()
        assert "ck_job_offers_status_valid" in str(exc_status.value)
        await session.rollback()
