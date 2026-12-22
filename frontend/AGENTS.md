# Frontend Architecture & Conventions (`frontend/`)

## Tech Stack & Invariants
- **Stack:** React 18/19, Vite, TypeScript, Tailwind CSS, shadcn/ui.
- **Strict Type Mirroring:** Every interface in `frontend/src/types/` MUST mirror `backend/app/schemas/` 1:1 (see `schema-sync` skill). Zero `any` or `Record<string, unknown>` (enforced by `.agents/hooks.json`).
- **Visual Design & Theme Parity:** Read and strictly follow `frontend/DESIGN_SYSTEM.md` (single source of truth for Dark/Light Mode palette tokens, borderless dark panels, warm neutral light mode, focus ergonomics, animations, and Polish UI localization).
- **Modern Web Standards:** Consult the `modern-web-guidance` skill before implementing non-trivial HTML/CSS/DOM patterns (modals, dialogs, forms, focus, scrollbars, accessibility).

## Core Views & Features
1. **Kanban & Job Queue:** Filtering (work model, deadlines, salary), parsing status indicators (`parsing` spinner, `failed_parsing` retry trigger), and "Upcoming Interviews" widget.
2. **Job Details & Recruitment Timeline:** Full CRUD for `recruitment_events` and attachments.
3. **CV Generation Dialog:** Baseline selector (Candidate Profile vs Archetype Preset from `base_cv_presets`), tailoring mode (`targeted_summary_keywords` vs `full`), persistent default sections, custom prompt, 2D loading animation.
4. **Split-View CV Editor:** Left pane with block editor, inline AI refinement (`refine-block`), and version switcher (`v1`, `v2`...). Right pane with 400ms debounced multi-page SVG preview (`string[]`). Responsive mobile tabs (*Edycja* / *Podgląd*).
5. **Candidate Knowledge Base:** Flexible date support (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`, `present`).
6. **Base CV Presets Manager:** CRUD and live SVG preview for CV archetypes.

## Skills & Quality Gates (Docker-Only)
- Use `schema-sync`, `ui-test-page` (for `/test-menu` sandbox work), `modern-web-guidance`, and `docker-check`.
- Before finishing any frontend change:
  1. Pass both frontend gates in `docker-check` (`npm run lint` with 0 warnings, `npm run build` with 0 errors).
  2. For non-trivial UI changes, verify both **Dark Mode** and **Light Mode** via the `browser` subagent following `frontend/DESIGN_SYSTEM.md`.
