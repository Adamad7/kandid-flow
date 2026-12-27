"""Tests verifying knowledge base preservation across test execution."""

import uuid
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy import delete

from app.models.candidate import CandidateProfile
from tests.conftest import (
    restore_candidate_profiles,
    snapshot_candidate_profiles,
    test_session_factory,
)


@pytest.mark.asyncio
async def test_session_uses_jan_kowalski_mock_knowledge_base(
    async_client: httpx.AsyncClient,
) -> None:
    """During test execution, the active knowledge base should be the Jan Kowalski mock profile."""
    resp = await async_client.get("/api/v1/candidate")
    assert resp.status_code == 200
    data = resp.json()
    assert data["full_name"] == "Jan Kowalski"
    assert data["contact_info"]["email"] == "jan.kowalski@example.com"


@pytest.mark.asyncio
async def test_snapshot_and_restore_preserves_exact_candidate_profile(
    async_client: httpx.AsyncClient,
) -> None:
    """Snapshot/restore must restore exact ID, JSONB payloads, and updated_at timestamp."""
    custom_id = uuid.uuid4()
    custom_updated_at = datetime(2025, 6, 15, 12, 30, 45, tzinfo=UTC)
    custom_contact = {
        "email": "anna.real@example.org",
        "phone": "+48 601 202 303",
        "location": "Gdańsk, Polska",
        "github": "github.com/annareal",
        "linkedin": "linkedin.com/in/annareal",
        "portfolio": "https://annareal.dev",
    }
    custom_sections = [
        {
            "id": "summary",
            "type": "summary",
            "title": "Podsumowanie",
            "content": "Prawdziwe dane użytkownika sprzed testów.",
        },
        {
            "id": "skills",
            "type": "skills",
            "title": "Umiejętności",
            "items": [{"category": "Core", "skills": ["Rust", "PostgreSQL"]}],
        },
    ]
    custom_default_sections = [
        {"id": "summary", "mode": "raw"},
        {"id": "skills", "mode": "ai"},
        {"id": "projects", "mode": "off"},
    ]

    # Seed custom "pre-test" user profile
    async with test_session_factory() as session:
        await session.execute(delete(CandidateProfile))
        session.add(
            CandidateProfile(
                id=custom_id,
                full_name="Anna Prawdziwa",
                contact_info=custom_contact,
                sections=custom_sections,
                default_sections=custom_default_sections,
                updated_at=custom_updated_at,
            )
        )
        await session.commit()

        saved_snapshot = await snapshot_candidate_profiles(session)

    # Simulate test resetting to Jan Kowalski mock data
    reset_resp = await async_client.post("/api/v1/candidate/reset-default")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["full_name"] == "Jan Kowalski"

    # Restore exact pre-test snapshot
    async with test_session_factory() as session:
        await restore_candidate_profiles(session, saved_snapshot)
        restored_snapshot = await snapshot_candidate_profiles(session)

    assert len(restored_snapshot) == 1
    restored = restored_snapshot[0]
    assert restored["id"] == custom_id
    assert restored["full_name"] == "Anna Prawdziwa"
    assert restored["contact_info"] == custom_contact
    assert restored["sections"] == custom_sections
    assert restored["default_sections"] == custom_default_sections
    assert restored["updated_at"] == custom_updated_at


@pytest.mark.asyncio
async def test_snapshot_and_restore_preserves_empty_candidate_table(
    async_client: httpx.AsyncClient,
) -> None:
    """Snapshot/restore must leave candidate_profile empty if it was empty before tests."""
    async with test_session_factory() as session:
        await session.execute(delete(CandidateProfile))
        await session.commit()
        empty_snapshot = await snapshot_candidate_profiles(session)

    assert empty_snapshot == []

    # Simulate test seeding Jan Kowalski
    reset_resp = await async_client.post("/api/v1/candidate/reset-default")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["full_name"] == "Jan Kowalski"

    # Restore empty snapshot
    async with test_session_factory() as session:
        await restore_candidate_profiles(session, empty_snapshot)
        restored_snapshot = await snapshot_candidate_profiles(session)

    assert restored_snapshot == []
