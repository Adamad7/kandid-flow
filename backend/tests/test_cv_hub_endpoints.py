"""Integration tests for global CV Hub endpoints (list all, rename, duplicate, delete)."""

import uuid

import httpx
import pytest

from app.database import async_session_factory
from app.models.cv import CVVersion
from app.models.job import JobOffer


async def _create_cv(
    job: JobOffer,
    *,
    version_number: int = 1,
    title: str | None = None,
    language: str = "pl",
) -> CVVersion:
    async with async_session_factory() as db:
        cv = CVVersion(
            job_offer_id=job.id,
            version_number=version_number,
            title=title,
            is_active=True,
            language=language,
            layout_schema={
                "full_name": "Jan Kowalski",
                "job_title": job.role_title or "Backend Developer",
                "language": language,
                "sections": [
                    {
                        "id": "summary",
                        "type": "summary",
                        "title": "Podsumowanie",
                        "content": "Doświadczony programista Python.",
                    }
                ],
            },
            change_summary="Initial test CV",
        )
        db.add(cv)
        await db.commit()
        await db.refresh(cv)
        return cv


@pytest.mark.asyncio
async def test_list_all_cvs_includes_job_metadata(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
):
    """GET /api/v1/cv should return CVs enriched with job role_title and company_name."""
    cv = await _create_cv(
        sample_job_offer,
        version_number=1,
        title="CV Główne Backend",
    )

    res = await async_client.get("/api/v1/cv")
    assert res.status_code == 200
    items = res.json()
    matched = [item for item in items if item["id"] == str(cv.id)]
    assert len(matched) == 1
    row = matched[0]
    assert row["title"] == "CV Główne Backend"
    assert row["job_role_title"] == sample_job_offer.role_title
    assert row["job_company_name"] == sample_job_offer.company_name
    assert row["job_status"] == sample_job_offer.status


@pytest.mark.asyncio
async def test_rename_cv_version(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
):
    """PATCH /api/v1/cv/{id} should update and normalize title."""
    cv = await _create_cv(sample_job_offer, title="Stara nazwa")

    patch_res = await async_client.patch(
        f"/api/v1/cv/{cv.id}",
        json={"title": "  Nowa nazwa CV  "},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["title"] == "Nowa nazwa CV"

    clear_res = await async_client.patch(
        f"/api/v1/cv/{cv.id}",
        json={"title": "   "},
    )
    assert clear_res.status_code == 200
    assert clear_res.json()["title"] is None


@pytest.mark.asyncio
async def test_duplicate_cv_version_same_and_different_job(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
):
    """POST /api/v1/cv/{id}/duplicate should clone CV for same or another job offer."""
    source_cv = await _create_cv(
        sample_job_offer,
        version_number=1,
        title="CV Bazowe Python",
    )

    # 1. Duplicate onto the same job offer with default title
    dup_same = await async_client.post(f"/api/v1/cv/{source_cv.id}/duplicate", json={})
    assert dup_same.status_code == 201
    same_data = dup_same.json()
    assert same_data["id"] != str(source_cv.id)
    assert same_data["job_offer_id"] == str(sample_job_offer.id)
    assert same_data["version_number"] == 2
    assert same_data["title"] == "CV Bazowe Python (kopia)"
    assert same_data["job_role_title"] == sample_job_offer.role_title
    assert same_data["job_company_name"] == sample_job_offer.company_name

    # 2. Duplicate onto a different job offer with custom title
    async with async_session_factory() as db:
        other_job = JobOffer(
            source_portal="generic",
            company_name="Other Tech Sp. z o.o.",
            role_title="Staff Python Engineer",
            status="ready",
            language="pl",
            raw_payload={"title": "Staff Python Engineer", "company": "Other Tech Sp. z o.o."},
        )
        db.add(other_job)
        await db.commit()
        await db.refresh(other_job)

    dup_other = await async_client.post(
        f"/api/v1/cv/{source_cv.id}/duplicate",
        json={
            "title": "CV pod Staff Python",
            "target_job_offer_id": str(other_job.id),
        },
    )
    assert dup_other.status_code == 201
    other_data = dup_other.json()
    assert other_data["job_offer_id"] == str(other_job.id)
    assert other_data["version_number"] == 1
    assert other_data["title"] == "CV pod Staff Python"
    assert other_data["job_role_title"] == "Staff Python Engineer"
    assert other_data["job_company_name"] == "Other Tech Sp. z o.o."


@pytest.mark.asyncio
async def test_delete_cv_version(
    async_client: httpx.AsyncClient,
    sample_job_offer: JobOffer,
):
    """DELETE /api/v1/cv/{id} should remove the CV version and return 204."""
    cv = await _create_cv(sample_job_offer, title="Do usunięcia")

    del_res = await async_client.delete(f"/api/v1/cv/{cv.id}")
    assert del_res.status_code == 204

    get_res = await async_client.get(f"/api/v1/cv/{cv.id}")
    assert get_res.status_code == 404

    # Deleting non-existent ID should return 404
    missing_res = await async_client.delete(f"/api/v1/cv/{uuid.uuid4()}")
    assert missing_res.status_code == 404
