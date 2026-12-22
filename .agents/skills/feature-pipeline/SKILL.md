---
name: feature-pipeline
description: Master Orchestrator skill to analyze requirements, update architecture plans, and coordinate Direct Full-Stack or Multi-Agent Specialist execution across Backend, Extension, and Frontend.
---

# Master Orchestrator & Execution Pipeline

Use this skill for **Direct Full-Stack** and **Multi-Agent Pipeline** work defined in `AGENTS.md`. Small, isolated single-module fixes use the **Fast Track** without a plan artifact.

Use `update_steps` once you commit to the execution phases and `update_focus` during multi-step investigation or verification.

---

## Phase 1: Impact Analysis & Planning Gate (MANDATORY STOP)

1. **Context-Efficient Spec & Codebase Analysis:**
   - Do **not** read the entire 32 KB `SPECIFICATION.md` blindly on every task. Inspect its section headings (`grep -n "^## " SPECIFICATION.md`) and read only the relevant line range, or delegate broad codebase/spec exploration to the `research` subagent (`Model: "flash"`).
   - For UI work, inspect `frontend/DESIGN_SYSTEM.md`.
2. **Choose Execution Tier:**
   - **Direct Full-Stack** (small cross-module changes: 1–2 fields/entities or ≤ 6 files): Plan for direct single-context implementation by the Lead Orchestrator (avoids subagent cold-start and handoff overhead).
   - **Multi-Agent Pipeline** (large features, parallelizable `frontend/` + `extension/` work, or major refactors): Plan scoped delegation to `backend-specialist`, `frontend-specialist`, and/or `extension-specialist`.
3. **Architecture & Spec Update:** If database schema, JSONB structure, or API contracts change, include the exact `SPECIFICATION.md` update in the plan.
4. **Generate Implementation Plan Artifact** (`ArtifactMetadata` with `RequestFeedback: true`, `UserFacing: true`).
5. **MANDATORY STOP & YIELD TURN:**
   - Present the plan to the user in Polish.
   - Ask for explicit approval (e.g., *"Czy akceptujesz ten plan implementacji?"*).
   - **STOP CALLING TOOLS IMMEDIATELY.** Do not invoke subagents or edit code until the user approves.

---

## Phase 2: Execution (Only After Plan Approval)

Track progress with `update_steps`.

### Path A — Direct Full-Stack (Single Context)
Execute in strict schema-first order without spawning specialist subagents:
1. Read `<module>/AGENTS.md` (and `frontend/DESIGN_SYSTEM.md` for UI) for each touched module.
2. Implement backend schemas (`backend/app/schemas/`), models/migrations (`db-migration` skill), and endpoints first.
3. Mirror schemas 1:1 into `frontend/src/types/` (`schema-sync` skill) and implement UI / extension changes.
4. Run all applicable quality gates from the `docker-check` skill (and `extractor-test` if `extension/` changed).

### Path B — Multi-Agent Pipeline (Specialist Delegation)

#### Subagent Brief Checklist
Because subagents start with a fresh context, every `invoke_subagent` prompt MUST include:
- **Goal & Scope:** Exact objective and allowed directory (`backend/`, `extension/`, or `frontend/`).
- **Authoritative Files & Diffs:** Relevant file paths and exact schema/contract diffs from upstream steps.
- **Acceptance Criteria:** Concrete expected behavior and edge cases.
- **Verification:** Instruct the specialist to run its gates from the `docker-check` skill (or `extractor-test` for extension) and report results.

#### Step 2.1: Backend Subagent (`backend/**`)
Delegate to `backend-specialist` (skills: `schema-sync` Phase A, `db-migration`, `typst-cv`, `docker-check`, `test-runner`):
1. Define strict nested Pydantic v2 models in `backend/app/schemas/` (zero raw `dict` / `Any`).
2. Update SQLAlchemy/SQLModel models, generate/test Alembic migrations (`db-migration` skill), and implement endpoints/services.
3. Pass all four backend gates in `docker-check` and return the exact schema diff.

*Wait for `backend-specialist` completion before starting dependent modules.*

#### Step 2.2: Extension (`extension/**`) & Frontend (`frontend/**`) — Parallelizable
Once backend schema contracts are finalized, `extension-specialist` and `frontend-specialist` are independent and **may be invoked in parallel**:

- **`extension-specialist`** (skill: `extractor-test`):
  1. Align `extension/src/extractors/` and `popup.js` with `backend/app/schemas/inbox.py`.
  2. Preserve MV3 security separation and URL canonicalization.
  3. Run `check_extractors.py --js-syntax` and validate payloads.
- **`frontend-specialist`** (skills: `schema-sync` Phase B, `docker-check`, `ui-test-page`, `modern-web-guidance`):
  1. Mirror updated Pydantic schemas 1:1 into `frontend/src/types/` (zero `any` or `Record<string, unknown>`).
  2. Implement React + shadcn/ui components with Polish UI copy and strict adherence to `frontend/DESIGN_SYSTEM.md`.
  3. Pass both frontend gates in `docker-check`.

### Step 2.3: Visual Verification (UI Changes)
For non-trivial UI changes or `/test-menu` work, invoke the `browser` subagent (`Model: "flash"`) against the running local frontend (`http://localhost:5173`) to verify:
- Both **Dark Mode** and **Light Mode** rendering (borderless dark panels, focus glow, contrast, no layout shift or text clipping, compliance with `frontend/DESIGN_SYSTEM.md`).
- Zero browser console errors.

### Error & Recovery Protocol
- **Container Not Running:** If `docker compose exec` fails because a container is stopped, run `docker compose ps` and `docker compose up -d`, then retry.
- **Quality Gate Failure:** Never ignore or bypass a failing lint, type, migration, test, or visual gate. Fix directly (Path A) or send the error output back to the responsible subagent via `send_message` (Path B) to fix and re-verify before Phase 3.

---

## Phase 3: Review & Git Release Gate (Interactive Modal & `git-commit` Skill)

1. **System Consistency Check:** Confirm cross-module alignment and that all applicable `docker-check` / `extractor-test` / visual gates passed. Mark all steps done in `update_steps`.
2. **Present Summary:** Summarize changes, modified files, and verification results in Polish.
3. **Interactive Git Approval Modal:** Invoke `ask_question` with:
   - `question`: *"Wszystkie zmiany zostały zweryfikowane. Co chcesz zrobić z wprowadzonymi zmianami?"*
   - `options`:
     - `(Recommended) Tak, wykonaj commit i push na gałąź main`
     - `Wypchnij na inną gałąź (podam nazwę w odpowiedzi)`
     - `Pomiń commit (pozostaw zmiany robocze lokalnie)`
4. **Execute Git Release:**
   - **Option 1:** Follow the `git-commit` skill to commit and push to `origin main`.
   - **Option 2:** Checkout/create the user-specified branch and follow the `git-commit` skill to push there.
   - **Option 3:** Conclude without committing, leaving working tree changes intact.
