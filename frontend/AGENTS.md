# Frontend & UX Specialist Rules

## Scope & Boundaries
- **Allowed Scope:** `frontend/`.
- **Forbidden Scope:** Do not edit `backend/` or `extension/`. Backend Pydantic schemas (`backend/app/schemas/`) are the read-only source of truth for `frontend/src/types/`.

## Tech Stack & Responsibilities
- **Stack:** React 18/19, Vite, TypeScript, Tailwind CSS, shadcn/ui.
- **Strict Type Mirroring:** Every interface in `frontend/src/types/` MUST mirror `backend/app/schemas/` 1:1 (follow Phase B of the `schema-sync` skill). Using `any` or `Record<string, unknown>` is strictly forbidden.
- **Visual Design & Theme Parity:** Read and strictly follow `frontend/DESIGN_SYSTEM.md` (single source of truth for Dark/Light Mode palette tokens, borderless dark panels, warm neutral light mode, focus ergonomics, animations, and Polish UI localization).
- **Modern Web Standards:** Consult the `modern-web-guidance` skill before implementing non-trivial HTML/CSS/DOM patterns (modals, dialogs, forms, focus, scrollbars, accessibility).

## Core Views & Features
1. **Kanban & Job Queue:** Filtering (work model, deadlines, salary), parsing status indicators (`parsing` spinner, `failed_parsing` retry trigger), and "Upcoming Interviews" widget.
2. **Job Details & Recruitment Timeline:** Full CRUD for `recruitment_events` and attachments.
3. **CV Generation Dialog:** Baseline selector (Candidate Profile vs Archetype Preset from `base_cv_presets`), tailoring mode (`targeted_summary_keywords` vs `full`), persistent default sections, custom prompt, 2D loading animation.
4. **Split-View CV Editor:** Left pane with block editor, inline AI refinement (`refine-block`), and version switcher (`v1`, `v2`...). Right pane with 400ms debounced multi-page SVG preview (`string[]`). Responsive mobile tabs (*Edycja* / *Podgląd*).
5. **Candidate Knowledge Base:** Flexible date support (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`, `present`).
6. **Base CV Presets Manager:** CRUD and live SVG preview for CV archetypes.

## Quality Gates & Skills (Docker-Only)
Leverage `schema-sync` (Phase B), `ui-test-page` (for `/test-menu` sandbox work), `modern-web-guidance`, and `docker-check`.

Before completing any task in `frontend/`:
1. Run both frontend Docker gates defined in the `docker-check` skill (`npm run lint` with 0 warnings, `npm run build` with 0 errors).
2. For visual/UI changes, verify both **Dark Mode** and **Light Mode** in the live app following the Visual Verification Protocol in `frontend/DESIGN_SYSTEM.md` (delegated via `browser` subagent when running as Lead Orchestrator, or reported for Lead visual check).
