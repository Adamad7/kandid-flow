<div align="center">

# KandidFlow

**Self-hosted IT recruitment pipeline, hybrid AI job intelligence, and sub-50ms Typst CV tailoring platform.**

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![Backend CI](https://github.com/Adamad7/kandid-flow/actions/workflows/backend-ci.yml/badge.svg)](.github/workflows/backend-ci.yml)
[![Frontend CI](https://github.com/Adamad7/kandid-flow/actions/workflows/frontend-ci.yml/badge.svg)](.github/workflows/frontend-ci.yml)
[![Python 3.12](https://img.shields.io/badge/Python-3.12+-3776AB?logo=python&logoColor=white)](backend/pyproject.toml)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](backend/app/main.py)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](frontend/package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)](frontend/tsconfig.json)
[![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)](docker-compose.yml)
[![Typst](https://img.shields.io/badge/Typst-Vector_CV_Engine-239DAD)](backend/app/templates/cv_base.typ)

[Overview](#-overview) • [Product Tour](#-product-tour) • [Architecture](#%EF%B8%8F-system-architecture) • [Engineering Highlights](#-engineering-highlights) • [Tech Stack](#-tech-stack) • [Quick Start](#-quick-start)

</div>

---

<p align="center">
  <img src="docs/screenshots/04-cv-editor-split-view.png" alt="KandidFlow Split-View Typst CV Editor with live vector SVG preview" width="100%" />
  <br />
  <sub><em>Split-View Typst CV Editor: structured drag-and-drop blocks &amp; inline AI refinement on the left, live sub-50ms vector SVG A4 preview on the right. (All screenshots use fictional demo data.)</em></sub>
</p>

---

## 🚀 Overview

Job searching in software engineering usually turns into a fragmented mess of browser tabs, spreadsheets, duplicated job descriptions, and tedious manual resume formatting.

**KandidFlow** replaces that entire workflow with a **privacy-first, self-hosted full-stack platform** that unifies three cooperating modules:

1. **Chromium Manifest v3 Extension (`extension/`)** — One-click job capture from **Just Join IT**, **Pracuj.pl**, **No Fluff Jobs**, **LinkedIn**, **the:protocol**, and any generic career page, complete with URL canonicalization, DOM noise removal, and cross-portal duplicate detection.
2. **Async Backend, Hybrid AI & Typst Engine (`backend/`)** — FastAPI + PostgreSQL 16 core with a crash-resilient `SKIP LOCKED` queue worker, a two-stage deterministic + hybrid LLM parser (local **Ollama** with automatic failover to **Google Gemini** / **OpenAI**), strict Pydantic v2 structured outputs, and a Rust-backed **Typst** compiler delivering multi-page vector SVGs in under 50 ms.
3. **Modern Dual-Theme Web UI (`frontend/`)** — Responsive React + TypeScript workspace with real-time Server-Sent Events (SSE), List & Kanban pipeline views, interview timeline tracking, recruitment funnel analytics, candidate knowledge base, archetype presets, and a live Split-View CV editor.

> **Privacy by Design:** Your candidate profile, salary expectations, interview notes, and application history stay on your own infrastructure (Docker Compose / Proxmox VE / Cloudflare Tunnel). Local Ollama models handle sensitive parsing by default, and API keys are loaded strictly from `.env` — never persisted in the database.

---

## 📸 Product Tour

> *Note: All screenshots below were captured against an isolated demo database using 100% fictional candidate data and fictional companies.*

### 1. Recruitment Pipeline — List & Kanban Views + Upcoming Interviews
Track every opportunity from ingestion to offer with real-time SSE status updates (`Na żywo`), priority star ratings (`1–5`), offer language badges (`PL` / `ENG`), work model & location filters, application deadline countdowns, customizable table columns, bulk actions, and automatic archiving of expired or rejected postings.

A dedicated **Upcoming Interviews & Milestones** widget stays pinned above the pipeline with direct meeting links (Google Meet / Teams), interviewer details, and homework deadlines.

<p align="center">
  <img src="docs/screenshots/01-pipeline-list-dark.png" alt="KandidFlow Job List View and Upcoming Interviews Widget in Dark Mode" width="100%" />
</p>

Switch seamlessly between the dense sortable **List View** and the 5-column visual **Kanban Board** (`Inbox` ➔ `Ready` ➔ `Applied` ➔ `Interview` ➔ `Offer`):

<p align="center">
  <img src="docs/screenshots/02-kanban-board-dark.png" alt="KandidFlow Kanban Board in Dark Mode" width="100%" />
</p>

---

### 2. AI-Normalized Job Details & Recruitment Timeline
Every captured posting is normalized by a two-stage parser (deterministic pre-parser + Micro-AI / Full-AI LLM call) into a clean, scannable brief: concise role summary, separated **must-have** vs. **nice-to-have** requirements, canonical technology stack tags, benefits, salary brackets, and contract type.

Inside the details modal, manage **recruitment timeline events** (interviews, live coding, homework deadlines), private notes, file attachments, and all tailored CV versions linked to that application.

<p align="center">
  <img src="docs/screenshots/03-job-details-timeline.png" alt="KandidFlow Job Details Modal with AI-parsed requirements and tech stack" width="100%" />
</p>

---

### 3. Split-View Typst CV Editor & Inline AI Refinement
Generate a tailored CV directly from your Candidate Knowledge Base or a reusable Role Archetype Preset — choosing per-section behavior (`off` / `raw` / `ai`), target language (`PL` / `EN`), and custom prompt instructions.

- **Sub-50ms Rust-Backed Typst Rendering:** Live, debounced (400 ms) multi-page vector SVG preview with zoom controls and click-to-edit highlighting.
- **Drag-and-Drop Multi-Page Layout:** Reorder sections or move blocks across pages without touching raw LaTeX/Typst syntax.
- **Inline Block-Level AI Refinement:** Trigger targeted AI edits on any individual section (e.g., *"Emphasize Kubernetes and FastAPI"*, *"Shorten to fit 1 page A4"*) with strict factual grounding.
- **Granular Typography & Styling Panel:** Tune accent colors, fonts, weights, font sizes, line height, section spacing, and page margins in real time.
- **Immutable Version History & PDF Export:** Compare/switch versions (`v1`, `v2`, ...) with change summaries and export crisp, ATS-friendly binary PDFs with selectable text and clickable links.

<p align="center">
  <img src="docs/screenshots/04-cv-editor-split-view.png" alt="KandidFlow Split-View CV Editor" width="100%" />
</p>

---

### 4. Unified "Moje CV" Hub & Role Archetype Presets
Maintain reusable **Base CV Presets** tailored to distinct career tracks (e.g., *Full-Stack Engineer*, *Platform & DevOps Engineer*, *Backend Python Engineer (EN)*) alongside a searchable library of every job-specific CV version you have generated — with one-click editing, duplication, quick preview, and PDF download.

<p align="center">
  <img src="docs/screenshots/05-cv-hub-presets.png" alt="KandidFlow Moje CV Hub showing Base CV Presets and tailored CV versions" width="100%" />
</p>

---

### 5. Modular Candidate Knowledge Base & AI Import
Your career history lives once in a strictly typed, modular Knowledge Base supporting 12 section types (Summary, Skills, Experience, Projects, Education, Certificates, Languages, Trainings, Achievements, Interests, GDPR Clause, Custom blocks) with flexible date expressions (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`, `present`).

Use **„Uzupełnij za pomocą AI”** to bootstrap or update your entire profile from pasted notes or uploaded `.txt` / `.md` files via Structured Outputs.

<p align="center">
  <img src="docs/screenshots/06-knowledge-base.png" alt="KandidFlow Candidate Knowledge Base Editor" width="100%" />
</p>

---

### 6. Recruitment Analytics & Conversion Funnel
Measure your job search like an engineering funnel: total tracked offers, active applications, interviews, offers received, overall response rate, average time-to-contact, stage-by-stage conversion funnel, work-model distribution, and portal effectiveness comparison (*Just Join IT* vs. *No Fluff Jobs* vs. *Pracuj.pl* vs. *LinkedIn* vs. *the:protocol*).

<p align="center">
  <img src="docs/screenshots/07-analytics-dashboard.png" alt="KandidFlow Recruitment Analytics Dashboard" width="100%" />
</p>

---

### 7. Central AI Model Registry & Hybrid Per-Task Routing
Configure local (**Ollama**) and cloud (**Google Gemini**, **OpenAI**) models in a single registry with live connectivity & latency probes (`Zweryfikowany`), context-window limits, and reasoning/thinking toggles.

Assign independent **primary + fallback** models for each AI workflow (`job_parsing`, `knowledge_base_parsing`, `cv_generation`, `cv_refinement`) and customize the CV generation system prompt directly from the UI.

<p align="center">
  <img src="docs/screenshots/08-ai-settings.png" alt="KandidFlow AI Model Registry and Per-Task Routing Settings" width="100%" />
</p>

---

### 8. Dual Theme Parity (Dark Mode & Warm-Neutral Light Mode)
Engineered from a centralized design system (`frontend/DESIGN_SYSTEM.md`) featuring borderless dark surfaces for low-glare focus and a warm-neutral off-white Light Mode with full contrast parity and zero layout shift on toggle.

<p align="center">
  <img src="docs/screenshots/09-pipeline-list-light.png" alt="KandidFlow Pipeline View in Warm-Neutral Light Mode" width="100%" />
</p>

---

### 9. One-Click Chromium MV3 Browser Extension
Built with zero-bundler Vanilla JavaScript (Manifest v3) and aligned with the Web UI design system:
- **Strategy-Pattern DOM Extractors:** Dedicated parsers for **Just Join IT**, **Pracuj.pl** (`__NEXT_DATA__` + targeted DOM), **No Fluff Jobs**, **LinkedIn** (2025/2026 SDUI, split-view search, and public guest SSR), **the:protocol**, and a JSON-LD `JobPosting` generic fallback.
- **URL Canonicalization & Cross-Portal Deduplication:** Strips tracking parameters (`utm_*`, `searchId`) and checks `GET /api/v1/inbox/check` before submission to flag duplicates even across different job boards.
- **Manual Entry Mode:** Capture offers from Slack, Discord, Facebook groups, or direct recruiter messages directly from the popup.

---

## 🏛️ System Architecture

```mermaid
flowchart TB
    subgraph EXT["Chromium Extension (Manifest v3)"]
        E1["Strategy Extractors<br/>(JustJoin, Pracuj, NFJ, LinkedIn, the:protocol, Fallback)"]
        E2["Popup UI & Service Worker<br/>(URL Canonicalizer + Duplicate Check)"]
        E1 --> E2
    end

    subgraph BE["KandidFlow Backend (Python 3.12 / FastAPI)"]
        API["REST API & Real-Time SSE Stream<br/>(/api/v1/* + /api/v1/events/stream)"]
        PRE["Stage 1: Deterministic Heuristic Parser<br/>(Tech stack, seniority, boilerplate strip)"]
        Q["FIFO Async Queue Worker<br/>(PostgreSQL SKIP LOCKED + asyncio.Lock)"]
        LLM["Hybrid LLM Orchestrator<br/>(Primary ➔ Automatic Fallback + Structured Outputs)"]
        TYP["Rust-Backed Typst Compiler<br/>(.typ ➔ Vector SVG[] & Binary PDF)"]
        API --> Q
        Q --> PRE --> LLM
        API --> TYP
    end

    subgraph DATA["Persistence & AI Providers"]
        PG[("PostgreSQL 16<br/>Relational + Validated JSONB")]
        OL["Local Ollama<br/>(e.g. Qwen 2.5 14B)"]
        CL["Cloud APIs<br/>(Google Gemini / OpenAI)"]
        LLM --> OL
        LLM -.->|Automatic Failover| CL
    end

    subgraph FE["Web UI (React 19 + TypeScript + Tailwind + shadcn/ui)"]
        UI["Pipeline (List/Kanban) • Job Details & Timeline • Moje CV Hub<br/>Split-View CV Editor • Knowledge Base • Analytics • AI Settings"]
    end

    E2 -->|"POST /api/v1/inbox (API Token)"| API
    API <--> PG
    Q <--> PG
    UI <-->|"REST + Live SSE"| API
    TYP -->|"Sub-50ms SVG[] / PDF"| UI
```

---

## 🛠️ Engineering Highlights

Key architectural decisions that make KandidFlow reliable, maintainable, and fast:

| Area | Engineering Pattern |
| :--- | :--- |
| **End-to-End Type Safety** | Strict **Pydantic v2** schemas validate every PostgreSQL `JSONB` column (`raw_payload`, `structured_data`, `sections`, `layout_schema`, `tasks_config`) at the application boundary — mirrored 1:1 in strict TypeScript interfaces (`frontend/src/types/`) with zero raw `dict` / `any`. |
| **Crash-Resilient Ingestion Queue** | Database-backed FIFO worker powered by `SELECT ... FOR UPDATE SKIP LOCKED`, `asyncio.Event` wakeups, strict single-flight `asyncio.Lock`, and automatic orphan recovery on restart — zero external broker (Redis/Celery) needed. |
| **Cost-Optimized Two-Stage AI Parsing** | Stage 1 deterministically extracts structured portal metadata, seniority, tech stack, and strips GDPR boilerplate; Stage 2 runs a lightweight **Micro-AI** call for structured portals and reserves **Full-AI** extraction for unstructured/manual postings. |
| **Structured Outputs & Fail-Safe Grounding** | All LLM calls enforce JSON Schema derived directly from Pydantic models (Ollama `format` / LiteLLM `response_format`), with automatic primary-to-fallback provider failover and deterministic non-hallucinatory fallbacks. |
| **Sub-50ms Vector Resume Compilation** | Uses the official Rust-backed `typst` Python bindings to compile structured `CVLayoutSchema` blocks into multi-page SVG arrays for live preview and selectable-text PDFs on export. |
| **Real-Time UI Synchronization** | Server-Sent Events (SSE) broadcast `job_created`, `job_updated`, `job_deleted`, and batch mutations so parsing progress, queue states, and multi-tab edits stay live without polling overhead. |
| **Reproducible Docker-Only Workflow** | Every lint, type check, migration, pytest suite, and production build runs inside isolated Docker containers, matching GitHub Actions CI (`backend-ci.yml` & `frontend-ci.yml`). |

---

## 🧰 Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend** | Python 3.12, FastAPI, SQLAlchemy 2.0 (async) / SQLModel, Pydantic v2, Alembic, `httpx`, `pytest`, `ruff` |
| **Database** | PostgreSQL 16 (Relational + GIN-indexed arrays + strictly validated `JSONB` + `SKIP LOCKED` queue) |
| **AI & Document Engine** | Local Ollama, Google Gemini, OpenAI (via LiteLLM / JSON Schema Structured Outputs), Rust-backed Typst |
| **Frontend** | React 19, TypeScript (strict), Vite, Tailwind CSS, shadcn/ui, Lucide Icons, native SSE |
| **Browser Extension** | Chromium Manifest v3, Vanilla JavaScript (zero build step), Strategy-Pattern DOM extractors |
| **Infrastructure & CI** | Docker & Docker Compose, GitHub Actions (`backend-ci.yml`, `frontend-ci.yml`), Cloudflare Tunnel ready |

---

## ⚡ Quick Start

### 1. Prerequisites
- **Docker Engine 24.0+** & **Docker Compose v2.20+**
- Chromium-based browser (Chrome, Brave, Edge) for the browser extension
- *(Optional)* Local [Ollama](https://ollama.com/) instance for offline/private AI processing

### 2. Configure Environment
Clone the repository and copy the environment template:
```bash
git clone https://github.com/Adamad7/kandid-flow.git
cd kandid-flow
cp .env.example .env
```
Edit `.env` to set your cloud API keys (`GEMINI_API_KEY` and/or `OPENAI_API_KEY`), `EXTENSION_API_TOKEN`, and optional port mappings.

### 3. Start Services & Apply Migrations
```bash
docker compose up -d
docker compose exec backend alembic upgrade head
```

### 4. *(Optional)* Seed Fictional Development Data
```bash
docker compose exec backend python scripts/seed_dev.py
```

### 5. Access the Application
- **Web UI (local):** [http://localhost:5173](http://localhost:5173)
- **Web UI (LAN devices):** `http://<HOST_LAN_IP>:5173` *(API & SSE traffic is proxied automatically via same-origin `/api` — no IP hardcoding required)*
- **Interactive API Docs (Swagger):** [http://localhost:8000/docs](http://localhost:8000/docs)
- **Health Check:** [http://localhost:5173/health](http://localhost:5173/health) (or [http://localhost:8000/health](http://localhost:8000/health))

---

## 🧩 Browser Extension Setup

1. Open `chrome://extensions/` in any Chromium-based browser.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `extension/` directory from this repository.
4. Click the KandidFlow icon, open **Settings**, and configure:
   - **Backend Server URL:** `http://localhost:8000` (or your remote Cloudflare Tunnel URL)
   - **API Token:** Matching `EXTENSION_API_TOKEN` from `.env`
5. Visit any supported job portal (*Just Join IT*, *Pracuj.pl*, *No Fluff Jobs*, *LinkedIn*, *the:protocol*) and click **Zapisz ofertę** — or use **Dodaj ofertę ręcznie** on any other webpage.

---

## 🧪 Quality Gates & CI Checks (Docker-Only)

All linters, tests, and builds execute inside Docker containers to maintain 1:1 parity with CI:

```bash
# Backend linting & formatting
docker compose exec backend ruff check .
docker compose exec backend ruff format --check .

# Backend automated test suite (FastAPI, parsers, Typst compiler, schemas)
docker compose exec backend pytest

# Frontend linting & TypeScript + Vite production build
docker compose exec frontend npm run lint
docker compose exec frontend npm run build
```

---

## 📄 License

This project is licensed under the **GNU Affero General Public License v3.0 (AGPLv3)**. See [LICENSE](LICENSE) for full details.
