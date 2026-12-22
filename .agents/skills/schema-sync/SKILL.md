---
name: schema-sync
description: Synchronize PostgreSQL models, Alembic migrations, Pydantic v2 schemas, and TypeScript 1:1 interfaces across Backend and Frontend boundaries. Use when adding or modifying database fields, JSONB structures, or API payloads.
---

# Schema Synchronization Skill

Strict typing in `backend/app/schemas/` and `frontend/src/types/` is mechanically enforced on every edit by `.agents/hooks.json` (`schema-type-guard`).

When executing in **Multi-Agent Pipeline** mode, each specialist stays strictly within its directory scope and the Lead Orchestrator coordinates the handoff between Phase A and Phase B. In **Direct Full-Stack** mode, the Lead Orchestrator completes Phase A then Phase B sequentially.

---

## Phase A — Backend (`backend/**`)

### 1. Pydantic v2 Schema First (`backend/app/schemas/`)
- Every PostgreSQL `JSONB` column MUST be represented by explicit, nested Pydantic `BaseModel` classes.
- Never use raw `dict`, `dict[str, Any]`, or `Any`.
- For `candidate_profile.sections`, preserve flexible date validation (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`, `present`).

### 2. Database Model & Alembic Migration (`backend/app/models/` & `backend/alembic/`)
- Update the corresponding SQLAlchemy 2.0 / SQLModel definition in `backend/app/models/`.
- Generate, inspect, apply, and rollback-test the migration inside Docker using the `db-migration` skill.
- Run all backend quality gates defined in the `docker-check` skill.

### 3. Handoff Summary (Multi-Agent Mode)
Report the exact modified schema files in `backend/app/schemas/` and list every added, renamed, or changed field, enum, and nullable union so `frontend-specialist` (and `extension-specialist` if `inbox.py` changed) receives an exact contract diff.

---

## Phase B — Frontend (`frontend/**`)

### 1. TypeScript 1:1 Mirror (`frontend/src/types/`)
- Read the updated Pydantic models in `backend/app/schemas/` as the read-only source of truth.
- Mirror every model field, literal/enum union, and optional nullable (`T | null`) 1:1 into `frontend/src/types/`.
- Never use `any` or `Record<string, unknown>`.

### 2. Verify Frontend Gates
Run both frontend quality gates defined in the `docker-check` skill (`npm run lint`, `npm run build`).
