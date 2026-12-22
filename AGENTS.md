# KandidFlow — Project Rules

## 1. Core Invariants

1. **Plan-First for Non-Trivial Changes:**
   - **Direct Execution:** Small, isolated fixes (typos, minor copy/CSS tweaks, isolated test fixes) with zero schema, API, or architectural impact can be implemented directly.
   - **Plan-First Gate:** For new features, database/JSONB/API schema changes, multi-module work, or refactors, follow the `feature-pipeline` skill: inspect relevant sections of `SPECIFICATION.md`, present a concise **Implementation Plan** artifact (`RequestFeedback: true`, `UserFacing: true`) in Polish, and **STOP calling tools** until the user explicitly approves.
2. **Docker-Only Execution (NEVER Run Dev Tools on Host):**
   - Never run `pip`, `uv`, `poetry`, `npm`, `npx`, `node`, `eslint`, `prettier`, `ruff`, `tsc`, `alembic`, `pytest`, `uvicorn`, `vite`, `typst`, or dev servers directly on the host (mechanically enforced by `.agents/hooks.json`).
   - Run all linters, type checks, migrations, tests, and builds inside Docker (`docker compose exec` / `docker compose run --rm`). Use the `docker-check` skill as the single source of truth for quality-gate commands.
   - To add dependencies, edit `backend/pyproject.toml` or `frontend/package.json`, then rebuild via `docker compose build <service> && docker compose up -d <service>`.
3. **Schema-First & Strict Typing (Zero Raw Dicts / `any`):**
   - Define Pydantic v2 models (`backend/app/schemas/`) before implementing frontend or extension changes.
   - Raw `dict`, `dict[str, Any]`, or `Any` in Pydantic schema fields and `any` / `Record<string, unknown>` in `frontend/src/types/` are forbidden (mechanically enforced on every edit and at stop via `.agents/hooks.json`).
4. **English Codebase, Polish UI:** All code, identifiers, comments, docs, and DB schemas must be in English. All user-facing web UI copy, extension labels, and default Polish CV templates must be in Polish.
5. **Visual Design & Verification:** All UI work must follow `frontend/DESIGN_SYSTEM.md` (Light & Dark Mode parity, borderless dark panels, warm neutral light mode, focus ergonomics) and verify non-trivial visual changes in both themes via the `browser` subagent.
6. **No Secrets in Repo or DB:** Load `GEMINI_API_KEY`, `OPENAI_API_KEY`, and `EXTENSION_API_TOKEN` exclusively from `.env` via Pydantic `BaseSettings` (documented in `.env.example`). Never stage `.env` or store secrets in `app_settings`.
7. **License:** All contributions must comply with GNU AGPLv3.
8. **Controlled Git Commits & Pushes:** Never commit or push autonomously. Only commit and push after explicit user approval using the `git-commit` skill (`git push` is gated by `force_ask` in `.agents/hooks.json`).

## 2. Working Style (Single Full-Stack Agent + Functional Subagents)

- **Default to Single-Context Full-Stack Execution:** Handle backend, frontend, extension, and root/CI changes directly in one context to avoid cold-start and handoff overhead.
- **Read Module Context On Demand:** Before editing files in `backend/`, `frontend/`, or `extension/`, read the corresponding `<module>/AGENTS.md` (and `frontend/DESIGN_SYSTEM.md` for UI).
- **Delegate Functionally, Not by Job Title:**
  - Use `research` (`Model: "flash"`) for broad codebase or `SPECIFICATION.md` exploration when you want to keep the main context lean.
  - Use `browser` (`Model: "flash"`) for live Light/Dark Mode UI checks and extension DOM testing.
  - Use `self` (with `workspace: "share"` if editing concurrently) only when genuinely parallelizing large, independent workstreams (e.g., major simultaneous `frontend/` and `extension/` changes).
- **Maintain Parity:** Keep local development (`docker-compose.override.yml`) aligned with production (`docker-compose.yml`) and local quality gates aligned with `.github/workflows/`.
