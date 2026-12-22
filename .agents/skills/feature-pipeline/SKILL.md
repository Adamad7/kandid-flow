---
name: feature-pipeline
description: Full-stack feature delivery workflow covering impact analysis, mandatory plan approval, schema-first implementation, Docker and browser verification, and controlled Git release.
---

# Full-Stack Feature Delivery Pipeline

Use this skill for non-trivial changes (new features, database/JSONB/API contract changes, multi-module work, or refactors). Small, isolated fixes can be executed directly without a plan artifact.

Track multi-step execution with `update_steps` and `update_focus`.

---

## Phase 1: Impact Analysis & Planning Gate (MANDATORY STOP)

1. **Context-Efficient Analysis:**
   - Do **not** read the entire 32 KB `SPECIFICATION.md` blindly. Inspect section headings (`grep -n "^## " SPECIFICATION.md`) and read only the relevant range, or delegate broad codebase/spec exploration to the `research` subagent (`Model: "flash"`).
   - Read `<module>/AGENTS.md` for each module you plan to touch (and `frontend/DESIGN_SYSTEM.md` for UI changes).
2. **Architecture & Spec Alignment:**
   - If database schema, JSONB structure, or API contracts change, include the corresponding `SPECIFICATION.md` updates in the plan.
3. **Generate Implementation Plan Artifact** (`ArtifactMetadata` with `RequestFeedback: true`, `UserFacing: true`).
4. **MANDATORY STOP & YIELD TURN:**
   - Present the plan to the user in Polish.
   - Ask for explicit approval (e.g., *"Czy akceptujesz ten plan implementacji?"*).
   - **STOP CALLING TOOLS IMMEDIATELY.** Do not edit code until the user approves.

---

## Phase 2: Schema-First Execution (Only After Plan Approval)

Execute directly in a single full-stack context by default. Only spawn parallel `self` subagents (with `workspace: "share"` if editing concurrently) when a task has large, truly independent workstreams (e.g., major simultaneous `frontend/` and `extension/` refactors).

### Step 2.1: Backend & Schema First (`backend/**`)
1. Define explicit nested Pydantic v2 models in `backend/app/schemas/` (zero raw `dict` / `Any`).
2. Update SQLAlchemy/SQLModel models and generate/apply/rollback-test Alembic migrations inside Docker (`db-migration` skill).
3. Implement FastAPI endpoints, services, or Typst updates (`typst-cv` skill) and cover with tests (`test-runner` skill).
4. Run all applicable backend gates from the `docker-check` skill.

### Step 2.2: Frontend (`frontend/**`) & Extension (`extension/**`)
1. **Frontend:**
   - Mirror Pydantic schemas 1:1 into `frontend/src/types/` (`schema-sync` skill; zero `any` or `Record<string, unknown>`).
   - Consult `modern-web-guidance` for non-trivial HTML/CSS/DOM patterns and adhere strictly to `frontend/DESIGN_SYSTEM.md` (Polish UI copy, Light & Dark Mode parity).
   - Run both frontend gates from the `docker-check` skill (`npm run lint`, `npm run build`).
2. **Extension (if `ExtractedJobPayload` or scraping changed):**
   - Align `extension/src/extractors/` and `popup.js` with `backend/app/schemas/inbox.py` while preserving MV3 zero-network content scripts.
   - Run `check_extractors.py --js-syntax` and validate payloads (`extractor-test` skill).

### Step 2.3: Live Visual Verification (UI Changes)
For non-trivial UI changes or `/test-menu` work, invoke the `browser` subagent (`Model: "flash"`) against the running local frontend (`http://localhost:5173`) to verify:
- Both **Dark Mode** and **Light Mode** rendering (borderless dark panels, focus glow, contrast, no layout shift or text clipping, compliance with `frontend/DESIGN_SYSTEM.md`).
- Zero browser console errors.

### Error & Recovery
- **Container Not Running:** Run `docker compose ps` and `docker compose up -d`, then retry.
- **Quality Gate Failure:** Never skip or bypass a failing lint, type, migration, test, or visual check. Fix and re-verify before Phase 3.

---

## Phase 3: Review & Git Release Gate

1. **Consistency Check:** Confirm cross-module alignment and that all applicable `docker-check`, `extractor-test`, and `browser` checks passed. Mark all steps done in `update_steps`.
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
