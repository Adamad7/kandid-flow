# Backend Architecture & Conventions (`backend/`)

## Tech Stack & Authoritative Sources
- **Stack:** Python 3.12+, FastAPI, SQLAlchemy 2.0 / SQLModel, Alembic, Pydantic v2, LiteLLM, Typst (`typst` Python package).
- **Avoid Guessing:** Inspect `backend/app/models/` for active PostgreSQL tables, `backend/app/schemas/` for DTOs and JSONB models, and `backend/app/api/v1/` for registered REST routers.

## Key Invariants
- **Strict Typing:** All REST DTOs and PostgreSQL `JSONB` columns must use explicit nested Pydantic v2 models in `backend/app/schemas/` (zero raw `dict`, `dict[str, Any]`, or `Any` — enforced by `.agents/hooks.json`).
- **DB Queue Worker (`services/job_parser.py`):** Poll `job_offers` (`status = 'inbox'`) using `SELECT ... FOR UPDATE SKIP LOCKED`, transitioning `inbox` -> `parsing` -> `ready` (or `failed_parsing` with `error_message`).
- **LLM Orchestrator (`services/llm_client.py`):** Enforce structured JSON outputs derived from Pydantic schemas. Maintain fallback chain: local Ollama first -> fallback to Gemini/OpenAI API on error/timeout.
- **Typst Compiler (`services/typst_compiler.py`):** Render `backend/app/templates/cv_base.typ` into `list[str]` (one vector SVG per page) for live preview, and binary `PDF` stream for export.

## Skills & Quality Gates (Docker-Only)
- `schema-sync`: Coordinating Pydantic schemas, DB models, migrations, and TypeScript 1:1 mirrors.
- `db-migration`: Generating, inspecting, applying, and rollback-testing Alembic revisions inside Docker.
- `typst-cv`: Editing `cv_base.typ` and verifying SVG/PDF compilation.
- `test-runner`: Running targeted or full `pytest` suites.
- `docker-check`: Single source of truth for all four mandatory backend gates (`ruff check`, `ruff format --check`, `alembic upgrade head`, `pytest -v`).
