# KandidFlow — Global Agent Rules

## 1. Inviolable Rules (Złote Zasady)

1. **Three-Tier Planning & Execution Routing:**
   - **Fast Track (No Plan Artifact):** Allowed for small, isolated single-module fixes (typos, minor copy/CSS adjustments, isolated unit test fixes) with zero schema, API, or architectural impact.
   - **Direct Full-Stack (Concise Plan, Single Context):** Preferred for small cross-module changes (e.g., adding 1–2 fields/entities or touching ≤ 6 files across `backend/` and `frontend/`). Present a concise **Implementation Plan** artifact (`RequestFeedback: true`, `UserFacing: true`) in Polish, **STOP calling tools** until approved, then implement directly in a single Lead Orchestrator context without subagent handoff overhead.
   - **Multi-Agent Pipeline (Full Plan + Specialist Subagents):** Required for large multi-module features, parallelizable `frontend/` + `extension/` work, or major architectural refactors. Follow the `feature-pipeline` skill: inspect relevant sections of `SPECIFICATION.md`, generate an **Implementation Plan** artifact (`RequestFeedback: true`, `UserFacing: true`), present it in Polish, and **STOP calling tools** until explicitly approved. Spawning subagents or editing code before approval is **STRICTLY FORBIDDEN**.
2. **Docker-Only Execution (NEVER Run on Host):**
   - **STRICTLY FORBIDDEN on host:** `pip`, `uv`, `poetry`, `npm`, `npx`, `node`, `eslint`, `prettier`, `ruff`, `tsc`, `alembic`, `pytest`, `uvicorn`, `vite`, `typst`, or running dev servers directly on the host machine (mechanically enforced via `.agents/hooks.json`).
   - All runtime environments, dependencies, migrations, linters, tests, and builds MUST execute inside Docker containers (`docker compose exec` / `docker compose run --rm`). See the `docker-check` skill as the single source of truth for quality-gate commands.
   - Add new dependencies directly to `backend/pyproject.toml` or `frontend/package.json`, then rebuild via `docker compose build <service> && docker compose up -d <service>`.
3. **Schema-First & Zero Raw Dicts for JSONB:**
   - Define all database schema changes and API payloads in Pydantic v2 schemas (`backend/app/schemas/`) BEFORE implementing frontend or extension logic.
   - Using raw `dict`, `dict[str, Any]`, or `Any` for PostgreSQL `JSONB` columns or TypeScript `any` / `Record<string, unknown>` is **STRICTLY FORBIDDEN** (mechanically guarded by `.agents/hooks.json`). Every JSONB structure requires explicit, nested Pydantic v2 models and 1:1 mirrored TypeScript interfaces.
4. **English Codebase & Polish UI:** All code, comments, documentation, database identifiers, and variable/function names must be in English. All user-facing web UI strings, extension UI labels, and default Polish CV templates must be in Polish.
5. **Visual Design Parity:** All UI work MUST follow `frontend/DESIGN_SYSTEM.md` (Dark & Light Mode parity, borderless dark panels, warm neutral light mode, focus ergonomics).
6. **No Secrets in Repo or Database:** Load `GEMINI_API_KEY`, `OPENAI_API_KEY`, and `EXTENSION_API_TOKEN` exclusively from `.env` via Pydantic `BaseSettings` (documented in `.env.example`). Never commit secrets or store them in `app_settings`.
7. **License Compliance:** All contributions must comply with the GNU AGPLv3 license.
8. **Controlled Git Commits & Pushes:** Subagents are strictly forbidden from executing `git commit` or `git push`. Only the **Lead Orchestrator** commits and pushes changes to the remote repository (`main` by default, or user-specified branch), **strictly upon explicit user approval** using the `git-commit` skill.

## 2. Lead Orchestrator Scope
- Root files (`docker-compose*.yml`, `.env.example`, `.github/`, `README.md`, `AGENTS.md`, `SPECIFICATION.md`, `.agents/`) belong to the Lead Orchestrator scope.
- Maintain parity between local development (`docker-compose.override.yml`) and production (`docker-compose.yml`), and between local quality gates and `.github/workflows/`.
- Git version control operations (`commit`, `push`) are exclusively handled by the Lead Orchestrator.

## 3. Interaction & Subagent Orchestration
- **Single Point of Contact:** The user interacts exclusively with the **Lead Orchestrator** in the chat.
- **Project Status & Diagnostics:** The Lead Orchestrator inspects `SPECIFICATION.md`, git logs, and Docker container health to answer project status questions.
- **Pipeline Orchestration:** For Direct Full-Stack and Multi-Agent Pipeline tasks, follow the `feature-pipeline` skill, use `update_steps` / `update_focus` for live progress, verify all quality gates in the `docker-check` skill (plus `browser` visual verification for non-trivial UI changes), and prompt via `ask_question` before running the `git-commit` skill.
