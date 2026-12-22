# KandidFlow — Visual Design Specification (Single Source of Truth)

This document is the authoritative visual specification for the KandidFlow web UI (`frontend/`). All new components, views, dialogs, and `/test-menu` style explorations MUST adhere to these principles and tokens.

---

## 1. Theme Architecture & Core Philosophy

- **Dual Theme Parity:** KandidFlow strictly supports both **Dark Mode** (enabled by default via `useTheme`) and **Light Mode**. Every component, dialog, badge, and form control MUST deliver high contrast, visual harmony, and zero clipping across both themes.
- **Polish UI Copy:** All user-facing labels, buttons, empty states, tooltips, and notifications MUST be written in Polish.
- **Central Color Token Source:** All application colors live in `frontend/src/theme/palette.js`, with a single `ACCENT_COLOR` constant (currently `#00BFFF`). `tailwind.config.js` automatically derives the `brand-50`..`brand-950` scale and injects all `:root` / `.dark` CSS variables (including `--primary`, `--ring`, `--kf-panel-glow`, scrollbar colors, and Typst hover variables). Never hardcode ad-hoc hex colors or `indigo-*` classes in components — always use `brand-*` or semantic CSS tokens.

---

## 2. Color Palette & Surface Elevation

### Light Mode — Warm Neutral Palette (Zero Cold Blue Tints)
- **Rule:** Light Mode surfaces MUST NEVER have cold, bluish slate tints (avoid `#f8fafc` / cold `slate-50` backgrounds).
- **Root Background:** Warm neutral off-white (`--background: 40 20% 98.5%`, `#faf9f7`, `stone-50`) — soft and warm without drifting into yellow or ecru (`#f5f5dc`).
- **Elevated Surfaces (Cards / Popovers):** Pure white (`--card: 0 0% 100%`) with subtle warm borders (`--border: 35 10% 91%`).
- **Secondary / Muted Surfaces:** `--secondary: 35 15% 96%`, `--muted: 35 15% 96%`.

### Dark Mode — Elevation Over Outlines
- **Rule:** Visual hierarchy in Dark Mode relies on **surface elevation**, never on harsh gray outlines.
- **Root Background:** Deep neutral (`--background: 0 0% 3.9%`, `dark:bg-neutral-950`).
- **Primary Panels / Cards / Modals:** Elevated neutral (`--card: 0 0% 9%`, `dark:bg-neutral-900`).
- **Interactive Controls / Secondary Surfaces:** `dark:bg-neutral-800` (`--secondary: 0 0% 14.9%`).
- **Header / Footer / Pagination Strips:** Harmonize shade and opacity with table/section headers (e.g., `dark:bg-neutral-800/80`).

### Primary & Semantic Accents
- **Primary Accent:** Defined once as `ACCENT_COLOR = "#00BFFF"` in `frontend/src/theme/palette.js` (auto-generating `brand-50`..`brand-950`, `--primary`, `--ring`, and `--accent`).
- **Destructive:** Light `--destructive: 0 84.2% 60.2%`, Dark `--destructive: 0 62.8% 30.6%`.
- **Base Radius:** `--radius: 1rem`.

### Flat Panel Hierarchy (No Nested Panels)
- **Single-Level Rule:** Use **one level of panels** over the root canvas. Avoid overusing panels and NEVER nest elevated panels inside other panels (e.g., card inside card, box inside panel).
- **Internal Grouping:** Organize content inside a panel using whitespace, typography hierarchy, grid alignment, or subtle single-axis dividers (`border-t` / `border-b`) instead of wrapped sub-panels or extra bordered boxes.
- **Exception:** Compact interactive controls (buttons, inputs, selects, segmented switches, pills/badges) and temporary overlays (dropdowns, tooltips, modals) are not treated as nested content panels.

### Panel Header Gradient
- **Localized Soft Fade Gradient:** All titled panels, entry cards, and detail modals (e.g., Knowledge Base entry cards, offer details modal) SHOULD apply the centralized `.kf-panel-glow` class (defined in `frontend/src/index.css`, driven by `--kf-panel-glow` generated from `ACCENT_COLOR` in `frontend/src/theme/palette.js`). It includes `background-clip: padding-box` so the gradient never bleeds through `1px` semi-transparent / `dark:border-transparent` rounded borders.
- **Clean Alignment:** Align panel titles flush with the left content edge (no decorative pencil/edit icon before editable inline titles).
- **Header Top Padding:** Every panel and modal MUST provide generous top padding above its title (e.g., `pt-5`–`pt-6` / `px-6 pt-6 pb-4` on modals, `p-5 sm:p-6` on cards) so headings never sit too close to the top edge. Never use undefined spacing tokens (such as `py-4.5`).

---

## 3. Dark Mode Structural Rules

### 3.1 Borderless Dark Mode Panels & Containers
- All primary panels, cards, widgets, and modal containers MUST use `dark:border-transparent` instead of visible borders (`dark:border-neutral-800`).
- **Always use `dark:border-transparent`, never `dark:border-0`** — this preserves exact `1px` box-model geometry and eliminates layout shift when toggling between Light and Dark modes.

### 3.2 Zero Style Leakage & Explicit Dark States
- Never rely on implicit inheritance from Light Mode. Every interactive state (`hover:`, `focus:`, `active:`, `disabled:`, checked/unchecked toggle branches) MUST declare an explicit `dark:` variant whenever styles diverge.
- In segmented controls, multi-position switches, and buttons, **every branch** (including "off" and disabled states) MUST explicitly define a dark background (e.g., `dark:bg-neutral-800`) to prevent accidental fallback to light backgrounds (`bg-white`).
- Strictly use standard Tailwind v3 tokens or validated arbitrary brackets (`[...]`). Never invent non-existent classes (e.g., `w-18`, `dark:bg-neutral-850`) unless explicitly defined in `tailwind.config.js`.

### 3.3 Subdued Dark Mode Hover Contrasts
- Interactive list items and table rows in Dark Mode MUST use subtle hover tints (`dark:hover:bg-neutral-800/35`), avoiding harsh high-contrast gray flashes.

---

## 4. Form Fields & Focus Ergonomics

For `Input`, `Textarea`, `DateInput`, `Select`, and custom controls:
1. **Idle Dark State:** Borderless (`dark:border-transparent`) on deep background (`dark:bg-neutral-950`).
2. **Background Stability:** Focused/active inputs in Dark Mode MUST keep the exact same background shade (`dark:focus:bg-neutral-950`) — never lighten on focus.
3. **Suppress Native Outline Flash:** Always include `outline-none focus:outline-none` in base input classes to eliminate the browser's default `-webkit-focus-ring-color` flash on mousedown.
4. **Accent Focus Glow:** Active focus states in Dark Mode MUST activate the centralized `brand` accent ring:
   ```text
   transition-colors dark:focus:border-brand-500/50 dark:focus:ring-2 dark:focus:ring-brand-500/40
   ```

---

## 5. Motion, Scrollbars & Special Views

- **Layout Stability:** `html { overflow-y: scroll; scrollbar-gutter: stable; }` prevents horizontal jumps when opening modals or switching tabs.
- **GPU-Composited Animations:** Reuse `.kf-backdrop-in/out`, `.kf-dialog-pop-down/up/center-in/out`, and `.kf-toast-in/out` from `frontend/src/index.css`. All custom animations MUST respect `@media (prefers-reduced-motion: reduce)`.
- **Typst Live Preview:** `.typst-page-svg` uses centralized accent hover highlights (`--kf-typst-hover-fill` / `--kf-typst-hover-stroke`, derived from `ACCENT_COLOR`) for interactive `kf-target:` blocks.
- **Responsive CV Editor:** Desktop Split-View (block editor left, 400ms debounced multi-page SVG preview right) collapses cleanly into mobile tabs (*Edycja* / *Podgląd*).

---

## 6. Visual Verification Protocol

Static checks (`npm run lint`, `npm run build`) cannot catch visual regressions, contrast issues, or Dark Mode style leakage. For non-trivial UI changes or `/test-menu` work:
1. Consult the `modern-web-guidance` skill before implementing complex HTML/CSS patterns (dialogs, popovers, forms, focus, scrollbars, accessibility).
2. Verify the running app in the `browser` subagent on `http://localhost:5173` (or the active frontend port):
   - Inspect both **Dark Mode** and **Light Mode** via the theme toggle.
   - Check panel borders (borderless in Dark Mode, no layout shift on toggle), form focus states, hover states, and Polish text wrapping/clipping.
   - Confirm zero browser console errors.
