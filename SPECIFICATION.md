# KandidFlow — Product & Technical Requirements Document (PRD/TRD)

**Version:** 1.1  
**License:** GNU Affero General Public License v3.0 (AGPLv3)  
**Target Environment:** Self-hosted (Docker Compose / Proxmox VE), remote access via Cloudflare Tunnel / Cloudflare Access.  
**GitHub Repository:** `kandid-flow`

---

## 1. Project Overview & Objective (Executive Summary)

**KandidFlow** is a self-hosted, modular platform for automating the IT recruitment workflow. The application eliminates the repetitive overhead of manual job copying, tedious formatting in graphic/document editors, and repetitive manual tailoring of application documents.

The system consists of three cooperating components:
1. **Browser Extension (Chromium MV3):** Capturing job postings from Polish and international job portals (Just Join IT, Pracuj.pl, No Fluff Jobs, LinkedIn, the:protocol) with automated URL canonicalization, noise removal, and metadata extraction.
2. **Backend & AI Engine (Python / FastAPI / Typst):** Normalizing job offers using a hybrid model chain (local Ollama with automatic fallback to cloud APIs) via a resilient database-backed queue, maintaining a strictly typed candidate knowledge base, scheduling recruitment pipeline events, tailoring resume contents, and providing instant Typst compilation to multi-page SVG (live preview) and PDF.
3. **Web UI (React / Vite / Tailwind / shadcn/ui):** Responsive Polish-language interface for pipeline tracking, recruitment event management, candidate profile management, base CV presets, and CV editing via a Split-View workspace with AI section assistance and version history.

---

## 2. System Architecture & Components

```text
┌────────────────────────────────────────────────────────┐
│             Chromium Extension (Manifest v3)           │
│   [Content Extractors] ──▶ [Popup / Service Worker]    │
└───────────────────────────┬────────────────────────────┘
                            │ POST /api/v1/inbox (API Token Auth)
                            ▼
┌────────────────────────────────────────────────────────┐
│            KandidFlow Backend (FastAPI Core)           │
│                                                        │
│  ┌───────────────────┐        ┌─────────────────────┐  │
│  │ Ingestion & DB    │───────▶│ LLM Orchestrator    │  │
│  │ Queue Worker      │        │ (LiteLLM / Fallback)│  │
│  └─────────┬─────────┘        └──────────┬──────────┘  │
│            │                             │             │
│            ▼                             ▼             │
│  ┌───────────────────┐        ┌─────────────────────┐  │
│  │ PostgreSQL DB     │        │ Typst Engine        │  │
│  │ (Relational+JSONB)│        │ (.typ ─▶ SVGs / PDF)│  │
│  └─────────▲─────────┘        └──────────┬──────────┘  │
│            │                             │             │
└────────────┼─────────────────────────────┼─────────────┘
             │ REST API                    │ SVG[] / PDF
             ▼                             ▼
┌────────────────────────────────────────────────────────┐
│             Web UI (React + Vite + shadcn/ui)          │
│   [Kanban Board] ── [Split-View Live CV] ── [Profile]  │
│   [Events Timeline] ── [Base CV Presets Manager]       │
└────────────────────────────────────────────────────────┘
```

---

## 3. Database Schema (PostgreSQL)

*Note: All `JSONB` columns (`raw_payload`, `structured_data`, `contact_info`, `sections`, `default_sections`, `layout_schema`) MUST be validated at the application boundary using strict, nested Pydantic v2 models (no untyped `dict[str, Any]`).*

### 3.1. Table: `job_offers`
Stores imported job postings and recruitment pipeline statuses.
* `id`: `UUID` (PK, default `gen_random_uuid()`)
* `source_url`: `TEXT NULL` (canonicalized URL stripped of tracking parameters like `utm_*`, `searchId`, etc.; optional for `generic`/manual entries; partial unique index `uq_job_offers_portal_source_url` enforces uniqueness when `source_url IS NOT NULL AND source_portal <> 'generic'`)
* `source_portal`: `VARCHAR(50)` (`justjoin`, `pracuj`, `nofluffjobs`, `linkedin`, `theprotocol`, `generic`)
* `source_name`: `VARCHAR(255) NULL` (custom user-entered source label, e.g., *"Facebook"*, *"grupa junior/staż z fb"*, or active browser tab title)
* `company_name`: `VARCHAR(255)`
* `role_title`: `VARCHAR(255)`
* `status`: `VARCHAR(50) NOT NULL DEFAULT 'inbox'` (`inbox`, `parsing`, `failed_parsing`, `ready`, `applied`, `interview`, `rejected`, `offer`, `archived`)
* `error_message`: `TEXT NULL` (populated if AI parsing fails)
* `language`: `VARCHAR(10) NOT NULL DEFAULT 'pl'` (`pl`, `en`)
* `work_model`: `VARCHAR(50)` (`remote`, `hybrid`, `onsite`)
* `work_model_details`: `TEXT` (e.g., *"Hybryda: 2 dni w miesiącu w biurze"*)
* `locations`: `TEXT[] DEFAULT '{}'` (list of cities/offices, e.g. `{"Warszawa", "Kraków"}`)
* `location_raw`: `TEXT NULL` (unmodified location string from posting)
* `application_deadline`: `DATE NULL`
* `salary_min`: `INTEGER NULL`
* `salary_max`: `INTEGER NULL`
* `salary_currency`: `VARCHAR(10) DEFAULT 'PLN'`
* `contract_type`: `VARCHAR(50)` (B2B, UoP, etc.)
* `rating`: `INTEGER NOT NULL DEFAULT 1` (offer priority score from 1 [least important] to 5 [critical/top priority])
* `raw_payload`: `JSONB NOT NULL` (original extraction payload from extension validated via `ExtractedJobPayload`)
* `structured_data`: `JSONB NULL` (must-have/nice-to-have requirements, tech stack, role summary parsed by AI validated via `StructuredJobData`)
* `match_report`: `JSONB NULL` (candidate-to-offer fit score 0–100, positioning summary, matched/missing keywords, requirement-to-evidence mappings, recommendations, and `generated_at` timestamp validated via `JobMatchReport`; computed during job parsing or on manual user recalculation)
* `notes`: `TEXT NULL`
* `created_at`: `TIMESTAMPTZ DEFAULT NOW()`
* `updated_at`: `TIMESTAMPTZ DEFAULT NOW()`

### 3.2. Table: `recruitment_events`
Stores scheduled recruitment stages, interviews, tests, and deadlines tied to specific job offers.
* `id`: `UUID` (PK, default `gen_random_uuid()`)
* `job_offer_id`: `UUID NOT NULL REFERENCES job_offers(id) ON DELETE CASCADE`
* `event_type`: `VARCHAR(50) NOT NULL` (`interview`, `task_deadline`, `other`)
* `title`: `VARCHAR(255) NOT NULL` (e.g., *"Rozmowa techniczna - live coding"*, *"HR screening z Julią"*)
* `scheduled_at`: `TIMESTAMPTZ NOT NULL` (exact date and time of the event)
* `location_or_link`: `TEXT NULL` (e.g., Google Meet link, Teams URL, office address)
* `interviewers`: `TEXT NULL` (names/roles of the recruitment team members)
* `notes`: `TEXT NULL` (preparation notes, questions to ask, post-interview feedback)
* `is_completed`: `BOOLEAN NOT NULL DEFAULT FALSE`
* `created_at`: `TIMESTAMPTZ DEFAULT NOW()`
* `updated_at`: `TIMESTAMPTZ DEFAULT NOW()`

### 3.3. Table: `candidate_profile`
Master knowledge base of the candidate, editable via Web UI.
* `id`: `UUID` (PK)
* `full_name`: `VARCHAR(255) NOT NULL`
* `contact_info`: `JSONB NOT NULL` (email, phone, location, GitHub/LinkedIn/portfolio links validated via `CandidateContactInfo`)
* `sections`: `JSONB NOT NULL` (polymorphic array of blocks: education, certificates, experience, projects [with optional `is_flagship: bool` flag marking candidate-selected flagship highlights], skills with flexible date strings e.g. `YYYY`, `YYYY-MM`, `YYYY-MM-DD`, `present` validated via `list[CandidateSectionBlock]`)
* `default_sections`: `JSONB NOT NULL` (array of section IDs selected by default in the CV generation dialog)
* `updated_at`: `TIMESTAMPTZ DEFAULT NOW()`

### 3.4. Table: `base_cv_presets`
Pre-crafted archetype templates (e.g. *"Flutter Developer"*, *"DevOps Engineer"*) serving as reusable starting baselines for rapid, job-tailored resume generation.
* `id`: `UUID` (PK, default `gen_random_uuid()`)
* `title`: `VARCHAR(100) NOT NULL` (e.g., *"Flutter Developer"*, *"DevOps / Linux Administrator"*)
* `language`: `VARCHAR(10) NOT NULL DEFAULT 'pl'` (`pl`, `en`)
* `layout_schema`: `JSONB NOT NULL` (pre-crafted structured CV blocks: summary, skills, experience, projects, education, certificates, clause validated via `CVLayoutSchema`)
* `created_at`: `TIMESTAMPTZ DEFAULT NOW()`
* `updated_at`: `TIMESTAMPTZ DEFAULT NOW()`

### 3.5. Table: `cv_versions`
Versioned historical records of generated and tailored CVs.
* `id`: `UUID` (PK, default `gen_random_uuid()`)
* `job_offer_id`: `UUID NOT NULL REFERENCES job_offers(id) ON DELETE CASCADE`
* `parent_preset_id`: `UUID NULL REFERENCES base_cv_presets(id) ON DELETE SET NULL` (optional archetype preset used as starting point)
* `version_number`: `INTEGER NOT NULL DEFAULT 1`
* `title`: `VARCHAR(200) NULL` (optional user-defined display name for the CV version)
* `is_active`: `BOOLEAN NOT NULL DEFAULT TRUE`
* `language`: `VARCHAR(10) NOT NULL DEFAULT 'pl'` (`pl`, `en`)
* `layout_schema`: `JSONB NOT NULL` (dynamic array of CV blocks and contents validated via `CVLayoutSchema`)
* `generation_warnings`: `JSONB NOT NULL DEFAULT '[]'::jsonb` (structured `list[CVSectionFallbackWarning]` listing AI-requested sections that fell back to baseline knowledge base or preset data, automatically cleared per section on successful `refine-block`)
* `change_summary`: `TEXT NULL` (e.g., *"Initial AI generation"*, *"Shortened project description"*)
* `created_at`: `TIMESTAMPTZ DEFAULT NOW()`

### 3.6. Table: `app_settings`
Runtime application configuration (Single source of truth for runtime AI task assignments and parsing modes; all API keys and secrets are injected strictly from `.env`). Initial defaults seeded once from `INITIAL_*` environment variables during first startup.
* `id`: `INTEGER PRIMARY KEY DEFAULT 1`
* `auto_parse_mode`: `VARCHAR(50) DEFAULT 'auto_ollama_fallback_api'` (`auto_ollama_fallback_api`, `auto_ollama_only`, `auto_api_only`, `manual`)
* `ollama_base_url`: `TEXT DEFAULT 'http://host.docker.internal:11434'`
* `ollama_model`: `VARCHAR(100) DEFAULT 'qwen2.5:14b'` *(legacy fallback mirror)*
* `api_provider`: `VARCHAR(50) DEFAULT 'gemini'` *(legacy fallback mirror)*
* `api_model`: `VARCHAR(100) DEFAULT 'gemini-3.8-flash'` *(legacy fallback mirror)*
* `tasks_config`: `JSONB NOT NULL DEFAULT '{}'::jsonb` (Granular AI task assignment validated via `AITasksConfig` for 5 distinct actions: `job_parsing`, `job_matching`, `cv_generation`, `cv_refinement`, `knowledge_base_parsing`. Each action stores `primary_model_id` and optional `fallback_model_id` referencing `ai_models.id`, optional `system_prompt` override, plus legacy model fields kept in sync for backward compatibility; when `job_matching` has no explicit model assigned, it inherits `job_parsing`'s model chain).
* `updated_at`: `TIMESTAMPTZ DEFAULT NOW()`
* *DTO Flags & Diagnostics (Computed at API level via `AppSettingsRead`)*: `models: list[AIModelRead]` (ordered list of registered models from `ai_models`), `has_gemini_api_key: bool`, `has_openai_api_key: bool`, `has_openrouter_api_key: bool`, `default_cv_generation_system_prompt: str`.
* *Discovery & Legacy Test Endpoints*: `GET /api/v1/settings/ollama/models` (detects and lists installed Ollama models with sizes/quantization), `POST /api/v1/settings/test-ollama` and `POST /api/v1/settings/test-cloud`.

### 3.7. Table: `ai_models`
Central registry of local (`ollama`) and cloud (`gemini`, `openai`, `openrouter`) AI models managed by the user.
* `id`: `UUID PRIMARY KEY`
* `name`: `VARCHAR(100) NOT NULL` (User-editable display name; defaults to `model_id[:100]`, max 100 chars)
* `kind`: `VARCHAR(20) NOT NULL` (`local` or `cloud`)
* `provider`: `VARCHAR(50) NOT NULL` (`ollama`, `gemini`, `openai`, or `openrouter`)
* `model_id`: `VARCHAR(100) NOT NULL` (Technical identifier sent to provider, e.g. `qwen2.5:14b`, `gemini-2.5-flash`, `deepseek/deepseek-v4.1-flash-1214`)
* `base_url`: `TEXT NULL` (Optional per-model Ollama base URL; falls back to `app_settings.ollama_base_url`)
* `context_window`: `INTEGER NOT NULL DEFAULT 8192` (`>= 2048`)
* `enable_thinking`: `BOOLEAN NOT NULL DEFAULT FALSE`
* `reasoning_effort`: `VARCHAR(20) NOT NULL DEFAULT 'medium'` (`low`, `medium`, `high`)
* `thinking_budget`: `INTEGER NULL`
* `is_verified`: `BOOLEAN NOT NULL DEFAULT FALSE` (`true` = `Zweryfikowany` via connectivity probe; `false` = `Niezweryfikowany`)
* `verified_at`: `TIMESTAMPTZ NULL`, `verification_message`: `TEXT NULL`
* `created_at`: `TIMESTAMPTZ DEFAULT NOW()`, `updated_at`: `TIMESTAMPTZ DEFAULT NOW()`
* *Model Registry Endpoints & Single-Model Rule*: `GET /api/v1/settings/models`, `POST /api/v1/settings/models`, `POST /api/v1/settings/models/test` (unsaved probe), `PUT /api/v1/settings/models/{model_id}`, `POST /api/v1/settings/models/{model_id}/duplicate`, `POST /api/v1/settings/models/{model_id}/test` (saved probe updating verification status), `DELETE /api/v1/settings/models/{model_id}`. Whenever `ai_models` contains exactly 1 model (after adding the first model or deleting down to 1 remaining model), that model is automatically assigned as `primary_model_id` for all 4 actions in `tasks_config`.

---

## 4. Module Architecture

### 4.1. Browser Extension (`extension/`)
* **Standard:** Manifest v3 (Vanilla JavaScript, zero bundlers/npm).
* **Execution & Security Architecture:**
  * `content.js` + `extractors/*.js`: Executed in page context solely to inspect DOM, canonicalize `source_url` (stripping tracking query parameters), and return `ExtractedJobPayload` via message passing (`chrome.runtime.onMessage`).
  * `popup.js` / `background.js`: Performs all HTTP requests (`GET /api/v1/inbox/check?title=...&company=...&application_deadline=...` for duplicate detection across multi-portal postings and `POST /api/v1/inbox` for submission) to avoid CORS and page-level CSP blocks.
* **Extraction (Strategy Pattern):**
  * `extractors/justjoin.js`: separated `tech_stack_raw` from requirements, PL/EN section heading classification (`must_have_raw`, `nice_to_have_raw`, `benefits_raw`), salary ranges, location list, experience level & contract type extraction.
  * `extractors/pracuj.js`: targeted sections (`section-requirements-expected`/`optional`, `section-technologies`, `section-benefits`) + Next.js `__NEXT_DATA__` extraction for `tech_stack_raw`, `must_have_raw`, `nice_to_have_raw`, `benefits_raw`, `experience_level_raw`, `contract_type_raw`, `salary_period`, and office cities.
  * `extractors/nofluffjobs.js`: separated `must_have_raw`, `nice_to_have_raw`, `tech_stack_raw`, `benefits_raw`, `experience_level_raw`, `contract_type_raw`, `salary_period`, locations, and header metadata.
  * `extractors/linkedin.js`: supports both full-screen (`/jobs/view/<id>`) and split-view/list (`/jobs/search/`, `/jobs/search-results/`, `/jobs/collections/`) LinkedIn views across 2025/2026 SDUI (`[data-sdui-screen*="JobDetails"]`, `[data-testid="expandable-text-box"]`), legacy Ember, and public guest SSR layouts; isolates active detail panel from left job list and Premium/ad sidebars, auto-expands collapsed descriptions, canonicalizes slugged and `currentJobId` URLs, strips administrative region tokens from `locations`, and classifies PL/EN requirement/benefit sections.
  * `extractors/theprotocol.js`: hybrid extraction (Next.js SSR state `__NEXT_DATA__` offer payload with semantic `data-test` selector fallbacks), separated `must_have_raw`/`nice_to_have_raw`/`benefits_raw`, `experience_level_raw`/`contract_type_raw`, multi-contract salary parsing, and office/remote tags.
  * `extractors/fallback.js`: DOM sanitizer stripping `nav`, `footer`, `script`, `style`, cookie consent elements, grabbing `<main>` or `<article>`, and extracting structured fields from JSON-LD `JobPosting` (`baseSalary`, `employmentType`, `jobLocationType`, `experienceRequirements`).
* **Popup UI:**
  * Main View: active tab title, canonical URL, duplicate warning badge (if matching role title, company name, and application deadline already exist in DB across portals), optional note input, "Zapisz ofertę" action button, operation status.
  * Unsupported / No-Offer View & Manual Entry View (`#manual-entry-view`): prominent "Dodaj ofertę ręcznie" button opening a manual form (title, company, salary range/currency/period, priority rating 1–5, editable `source_name` pre-filled with active tab title, editable `source_url` pre-filled with active tab URL, and description) submitting `source_portal='generic'` via `POST /api/v1/inbox`.
  * Settings View: backend `server_url` and `api_token` persisted via `chrome.storage.local`.

### 4.2. Backend (`backend/`)
* **Framework:** FastAPI (Python 3.12+) with Pydantic v2 and SQLAlchemy 2.0 / SQLModel.
* **Secrets Management:** `GEMINI_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, and `EXTENSION_API_TOKEN` are loaded exclusively via Pydantic `BaseSettings` from `.env` (never stored in PostgreSQL).
* **Deterministic Pre-Parser & Hybrid Normalization (`services/heuristic_job_parser.py` & `services/job_parser.py`):**
  * **Stage 1 (Deterministic):** Detects language (`pl`/`en`), seniority (`experience_level`), contract type (`B2B`/`UoP`/`UZ`/`UoD`), splits `must_have`/`nice_to_have`/`benefits` from structured portal fields or PL/EN headings, extracts canonical `tech_stack`, detects transitional/hidden hybrid schedules, and strips GDPR/boilerplate noise (`prepare_description_for_llm`).
  * **Stage 2 (Hybrid / Micro-AI vs Full-AI + Dedicated Candidate Fit Task):** Offer extraction (`task="job_parsing"`) uses a minimal, flat `$defs`-free dynamic JSON Schema (`build_strict_job_parsing_schema`) requesting **only missing/unresolved fields** while adapting description budgets and reasoning settings to the active `AIModel` profile (`get_effective_model_profile`). Candidate-to-offer fit scoring runs as a separate, focused step (`task="job_matching"`, `evaluate_job_match_with_ai`) using its own configurable model (inheriting `job_parsing` if unassigned), feeding only structured offer requirements + a token-efficient Candidate Profile Digest (`build_compact_candidate_digest`), with isolated error handling (falling back to deterministic scoring without failing offer parsing). Updating the Candidate Knowledge Base leaves existing offers' `match_report` unchanged; manual recalculation is available via `POST /api/v1/jobs/{id}/recalculate-match`.
  * **Manual Web UI Ingestion (`POST /api/v1/jobs`):** Accepts `JobOfferManualCreate` for adding offers from outside supported portals directly in the Web UI (even with only pasted description text and optional URL/source), queues them in `inbox`, wakes `job_parser_worker`, and broadcasts `job_created`.
* **Resilient Ingestion & Strict FIFO Sequential DB Queue Worker (`services/job_parser.py` & `services/job_state_service.py`):**
  * Event-driven (`asyncio.Event` wakeup on ingest or `inbox` transition) + polling loop fetching `job_offers` with `status = 'inbox'` ordered by `created_at ASC` using `SELECT ... FOR UPDATE SKIP LOCKED`, serialized via a strict `asyncio.Lock` so **only one offer is parsed / sent to LLM at a time** in FIFO order.
  * Recovers orphaned `parsing` jobs back to `inbox` on worker startup, runs periodic `auto_archive_expired_jobs` (excluding active `parsing` jobs) using `APP_TIMEZONE` (default `Europe/Warsaw`), and respects `auto_parse_mode == 'manual'`.
  * Manual retry endpoint (`POST /api/v1/jobs/{id}/reparse`) shares the singleton worker FIFO lock and preserves post-application statuses (`applied`, `interview`, `offer`, `rejected`, `archived`) on completion or failure.
  * Centralized domain state service (`JobStateService`) enforces valid manual transitions (blocking `parsing`), deadline-restore checks, and minimal forward status progression (`applied` -> `interview`) when scheduling an `interview` or `task_deadline` event. Recruitment event mutations emit consolidated `job_updated` SSE events, and `GET /api/v1/events` includes parent job context (`company_name`, `role_title`).
  * Lightweight list DTO (`JobOfferSummaryRead`, deferring `raw_payload`) powers `GET /api/v1/jobs`, while `GET /api/v1/jobs/{id}` returns full `JobOfferRead`, and batch endpoints emit consolidated SSE events (`jobs_batch_updated`, `jobs_batch_deleted`).
* **LLM Engine (`services/llm_client.py`):**
  * Enforces **Structured Outputs** (JSON Schema derived from Pydantic models via Ollama `format` and LiteLLM `response_format`, with automatic fallback to `json`/`json_object`), optimized `num_ctx` / `max_tokens` for `job_parsing`, and a shared `httpx.AsyncClient` connection pool.
  * Model-registry resilience chain: resolves `primary_model_id` and optional `fallback_model_id` from `tasks_config.<task>` (or explicit `ai_model_id` override from CV/Knowledge Base modals) against `ai_models`, executing primary first -> on network/timeout/validation error, automatically falls back to fallback model (or auto-uses the single registered model when only 1 model exists in `ai_models`).
  * Supports full CV generation (`services/cv_generator.py` & `services/cv_prompts.py`) as well as block-level inline AI refinement (`POST /api/v1/cv/{id}/refine-block`):
    * Uses editable `tasks_config.cv_generation.system_prompt` (or `DEFAULT_CV_GENERATION_SYSTEM_PROMPT`) combined with an automatic non-editable JSON output contract (`CVTailoredLLMOutput`) and `json.dumps`-serialized context.
    * Sends only `ai`-enabled sections to LLM (leaving `raw`, `off`, and `pagebreak` blocks untouched), injects existing `job.match_report` as auxiliary strategic context (keeping Candidate Knowledge Base as sole factual truth), enforces a T-shaped tailoring philosophy (offer core first + natural engineering ecosystem + thematic skill categories, hybrid project selection of 1–2 closest + 1 flagship with `is_flagship` slot protection, transferable fundamentals in `experience`, two-part anti-slop dash-free `summary` and cleaned `job_title` stripped of `f/m/x`/`Remote`/`B2B` artifacts, plus relevance-first prioritization of supporting sections), aligns `refine-block` and `audit-visual` with the same T-shaped standard, preserves preset `styling`, records structured per-section fallback warnings (`generation_warnings`) whenever any AI section is omitted, invalid, or hits LLM fallback, validates output via `CVLayoutSchema` before `commit()`, uses `SELECT ... FOR UPDATE` on `job_offers` for race-safe versioning, and uses a non-hallucinatory deterministic fallback when AI fails.
* **Candidate Knowledge Base Parser (`services/candidate_parser.py` & `api/v1/candidate.py`):**
  * Adaptive deterministic + LLM extraction (`POST /api/v1/candidate/ai-fill` for raw text and `POST /api/v1/candidate/ai-fill-file` for `.txt` / `.md` up to 1 MB UTF-8/BOM and native multimodal `.pdf` up to 10 MB).
  * Uses a flat, union-free **Structured Outputs** schema (`CandidateFlatLLMOutput`, zero `anyOf` nodes) with **Single-Pass** extraction (1 LLM call) for cloud and large-context (`>= 32k`) models, hybrid large-batch splitting for oversized documents, and batched segmented fallback (`CandidateLightSectionsLLMOutput`) for constrained local models (`< 32k`), alongside deterministic fast-paths (contacts regex, RODO clause, simple language lists, project URL backfill), cross-section guardrails, token usage telemetry, and fail-safe retry protection.
* **Typst Compiler (`services/typst_compiler.py`):**
  * Powered by the official Rust-backed `typst` Python package.
  * Template `backend/app/templates/cv_base.typ`: clean single-column, ATS-optimized layout iterating over arbitrary section blocks defined in `CVLayoutSchema`.
  * Preview Output: JSON array of vector `SVG` strings (`list[str]`, one SVG string per page) for sub-50ms multi-page live preview.
  * Export Output: binary `PDF` stream with selectable text and embedded links.

### 4.3. Web UI (`frontend/`)
* **Stack:** React 18/19 + Vite + TypeScript + Tailwind CSS + shadcn/ui.
* **Localization:** UI labels, placeholders, and actions are rendered in Polish.
* **Core Views:**
  1. **Job Pipeline (Queue / Kanban):** Job cards with explicit offer language badges (`PL` / `ENG`, omitting source portal badges), work model badges, location badges, salary badges, parsing status indicators (`parsing` spinner / `failed_parsing` retry button), application countdown timers, priority rating stars (`RatingStars`, 1-5 filled stars), and a language filter (`Wszystkie języki`, `Polski (PL)`, `Angielski (ENG)`). The active Kanban board strictly excludes rejected offers (which automatically route to the archive) across active columns: `inbox`, `ready`, `applied`, `interview`, and `offer`. Includes an "Upcoming Interviews" widget highlighting scheduled recruitment events.
  2. **Job List View (Lista ofert):** Data grid with "+ Dodaj ofertę" button (`AddManualJobModal` for manual/external offers via `POST /api/v1/jobs`), explicit offer language badges (`PL` / `ENG`, omitting source portal badges) alongside role titles, language filter (`Wszystkie języki`, `Polski (PL)`, `Angielski (ENG)`), dedicated rating column (`Ranga`), sorting by priority rating with application deadline tie-breaker (`sortField === "rating"`), rating filter dropdown, company location column (`Lokalizacja`), alphabetical location sorting (`sortField === "location"`), location filter dropdown derived from loaded postings, priority rating stars (`RatingStars` 1-5), search covering custom `source_name`, and bulk management. Active list automatically routes rejected offers to the Archive.
  3. **Job Details & Recruitment Timeline:** Detailed job description, overall candidate fit score bar displayed above the AI role summary, dedicated **Dopasowanie** tab (`JobMatchDetailsTab`) showing full match breakdown, knowledge-base date indicator (`generated_at`), and manual recalculation trigger, structured requirements breakdown, interactive offer language indicator/selector (`PL` / `ENG`) synchronized with backend alongside the source portal link, interactive priority rating selector with instant backend synchronization, recruitment events management (`/api/v1/events`), and stage transition controls (including direct rejection).
  4. **CV Generator Dialog:** Modal offering starting point selection: either raw Candidate Knowledge Base or an existing **Archetype Preset** (`base_cv_presets`), AI model selector populated from the `ai_models` registry (initialized from `tasks_config.cv_generation.primary_model_id`) & thinking mode, detected offer language indicator (`PL` / `ENG`) alongside CV output language selection (`Polski (PL)` / `Angielski (ENG)`), prominent short custom instruction input (`custom_instructions`, up to 2000 chars) with clickable quick-suggestion chips (including dynamic project focus), section selection toggles (`off` / `raw` / `ai`, persisting defaults), 2D loading animation during processing, immediately saving `v1` (with `parent_preset_id` if selected) to the database before redirecting to the editor.
  5. **Settings View (Ustawienia):** Three-section layout: (1) **Baza modeli AI** (`ai_models` CRUD with local/cloud Add/Edit modal, connectivity test saving as `Zweryfikowany` or unverified `Niezweryfikowany`, editable display name up to 100 chars defaulting to `model_id`, `Kopiuj`, `Usuń`, Ollama discovery), (2) **Przypisanie modeli do akcji** (selecting primary and optional fallback model from `ai_models` for `job_parsing`, `job_matching`, `knowledge_base_parsing`, `cv_generation`, `cv_refinement`, with automatic single-model assignment banner + inline `auto_parse_mode`), and (3) **Środowisko Ollama i klucze API (.env)** + the dedicated **„Prompt systemowy — Generowanie CV pod ofertę”** editor card with one-click reset.
  6. **Standalone CV Editor (Split-View — shared by Job CVs and Base CV Presets):**
     * Reused via thin wrappers (`JobCVEditor` for job-tailored CV versions and `PresetCVEditor` for creating/editing base archetype templates) so there is zero duplicated editor code.
     * Header navbar: context title (role & company for job CVs, or editable template title + badge for base templates), context controls (active version switcher `v1`/`v2` for job CVs, or language selector `PL`/`EN` for base templates), quick-save button with visual indicators, PDF export, and global theme switcher (`ThemeToggle`).
     * Left pane: structured block editing (supporting all 12 section types, adding missing standard/custom sections, removing sections, drag-and-drop multi-page arrangement, and inline AI refinement for job CVs), plus dedicated CV styling panel (`CVStylePanel`):
       - Typography controls: 2-column font family and weight (clean Polish labels), full-width font size range slider with dedicated `+` / `-` step buttons and direct numeric input, and per-element reset button defaulting individual font family to the active document font.
       - Line height, section spacing, and page margins: vertically stacked single-column layout with `+` / `-` controls, range sliders, numeric inputs, and individual reset buttons.
       - Accent color palette: compact square swatch tiles with selection indicators, hex input, native color picker, and reset button.
     * Draggable Resizer: interactive splitter bar allowing smooth horizontal resizing of the left and right panes on desktop (25% to 75% range).
     * Right pane: live, debounced (400ms) multi-page vector SVG preview (`string[]` rendered vertically page-by-page) with interactive click-to-edit highlighting, zoom toolbar, and non-passive `Ctrl + mouse wheel` zooming.
     * Mobile view: automatic tab switching (*Edycja* vs *Podgląd*) for ergonomic mobile editing.
  7. **Candidate Knowledge Base:** Modular block management (education, certificates, projects with a „Projekt flagowy” star toggle persisted via `is_flagship`, experience, languages, trainings, achievements, interests, custom blocks) with per-section saving, flexible date expressions (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`, `present`), and an AI auto-fill modal supporting pasted text, `.txt` / `.md` files (up to 1 MB), and native multimodal `.pdf` uploads (up to 10 MB) via Drag & Drop or file picker using the model assigned to `knowledge_base_parsing` in Settings.
  8. **Base CV Presets / Archetypes Manager:** Management workspace (`/api/v1/presets`) for listing, quick-previewing (via Typst SVG), and deleting role archetype presets, delegating both creation and editing directly to the full-screen standalone `CVEditor` (`PresetCVEditor`).
  9. **Archived Offers (Archiwum):** Dedicated workspace presenting archived and rejected job offers (`status IN ('archived', 'rejected')`), featuring a status filter (*Wszystkie statusy w archiwum*, *Odrzucone*, *Zarchiwizowane*), distinctive rose badge for rejected postings, status restoration workflow, auto-archiving inspection, and batch restoration/deletion.

---

## 5. User Flows

1. **Saving Job Posting:** User clicks extension icon -> extension canonicalizes URL and checks if offer exists -> user clicks "Zapisz ofertę" -> `POST /api/v1/inbox` -> backend saves `inbox` record -> DB worker picks up record (`parsing`), normalizes offer via Ollama/API fallback -> job state transitions to `ready` (or `failed_parsing` on error).
2. **Scheduling Recruitment Stage:** User opens job details -> clicks "Dodaj etap rekrutacji" -> sets title, date, meeting URL, and notes -> entry is persisted in `recruitment_events` and surfaced on the dashboard.
3. **Generating & Refining CV:** User clicks "Generuj CV" -> selects baseline source (Candidate Knowledge Base or Archetype Preset) -> selects tailoring mode (`targeted_summary_keywords` or `full`) -> backend synthesizes tailored content via LLM and **immediately commits `cv_versions` (v1)** -> Split-View editor opens -> user edits fields or triggers inline AI block refinement -> multi-page SVG preview updates in real time -> PDF downloaded on demand.
4. **Updating Profile & Presets:** User modifies blocks in "Moja baza wiedzy" (manually per section or via AI import from pasted text / `.txt` or `.md` file via `POST /api/v1/candidate/ai-fill` / `ai-fill-file`) or "Szablony bazowe (Presety)" -> changes persist directly to PostgreSQL with strict Pydantic schema validation.

---

## 6. Monorepo Directory Structure (`kandid-flow/`)

```text
kandid-flow/
├── .github/workflows/
│   ├── backend-ci.yml
│   └── frontend-ci.yml
├── LICENSE                          # GNU AGPLv3
├── README.md
├── AGENTS.md                        # Multi-Agent Operating Guidelines
├── SPECIFICATION.md                 # Product & Technical Requirements
├── docker-compose.yml               # Production compose
├── docker-compose.override.yml      # Local dev: bind mounts, hot-reload
├── .env.example
│
├── backend/
│   ├── Dockerfile
│   ├── pyproject.toml
│   ├── alembic/
│   └── app/
│       ├── main.py
│       ├── config.py
│       ├── database.py
│       ├── models/                  # SQLModel / SQLAlchemy (job, event, candidate, cv, settings, preset)
│       ├── schemas/                 # Strict Pydantic v2 DTOs + JSONB inner models
│       ├── services/                # llm_client, job_parser, cv_generator, typst_compiler
│       ├── templates/
│       │   └── cv_base.typ          # ATS-friendly Typst template
│       └── api/v1/                  # inbox, jobs, events, candidate, cv, presets, settings
│
├── frontend/
│   ├── Dockerfile
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   └── src/
│       ├── components/              # shadcn/ui, kanban, events, cv-editor, cv-preview, profile, presets
│       ├── hooks/
│       ├── lib/
│       └── types/                   # 1:1 TypeScript mirrors of backend/app/schemas/
│
└── extension/
    ├── manifest.json                # Manifest v3
    ├── popup.html
    ├── popup.js
    ├── popup.css
    ├── icons/
    └── src/
        ├── background.js            # Service Worker for API communication (optional if handled in popup.js)
        ├── content.js               # DOM extraction dispatcher & URL canonicalizer
        └── extractors/              # justjoin, pracuj, nofluffjobs, linkedin, theprotocol, fallback
```