---
name: schema-sync
description: Synchronize PostgreSQL models, Alembic migrations, Pydantic v2 schemas, and TypeScript 1:1 interfaces end-to-end. Use when adding or modifying database fields, JSONB structures, or API payloads.
---

# Schema Synchronization Skill

Strict typing in `backend/app/schemas/` and `frontend/src/types/` is mechanically enforced on every edit and at stop by `.agents/hooks.json` (`schema-type-guard` & `stop-safety-gate`).

---

## 1. Pydantic v2 Schema First (`backend/app/schemas/`)
- Represent every PostgreSQL `JSONB` column with explicit, nested Pydantic `BaseModel` classes.
- Never use raw `dict`, `dict[str, Any]`, or `Any` in schema fields.
- For `candidate_profile.sections`, preserve flexible date validation (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`, `present`).

## 2. Database Model & Alembic Migration (`backend/app/models/` & `backend/alembic/`)
- Update the corresponding SQLAlchemy 2.0 / SQLModel definition in `backend/app/models/`.
- Generate, inspect, apply, and rollback-test the migration inside Docker using the `db-migration` skill.
- Verify backend quality gates defined in the `docker-check` skill.

## 3. TypeScript 1:1 Mirror (`frontend/src/types/`) & Extension Alignment
- Mirror every added, renamed, or changed model field, literal/enum union, and nullable type (`T | null`) 1:1 from `backend/app/schemas/` into `frontend/src/types/`.
- Never use `any` or `Record<string, unknown>`.
- If `backend/app/schemas/inbox.py` (`ExtractedJobPayload`) changed, align `extension/src/extractors/` and `extension/popup.js` and verify with the `extractor-test` skill.
- Run both frontend gates defined in the `docker-check` skill (`npm run lint`, `npm run build`).
