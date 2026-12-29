# KandidFlow — Visual Design Specification (Single Source of Truth)

This document is the authoritative visual and interaction specification for the KandidFlow web UI (`frontend/`). All new components, views, dialogs, refactors, and `/test-menu` style explorations MUST adhere to these principles and tokens.

---

## 1. Theme Architecture & Core Philosophy

- **Compact & Functional First:** Prioritize high information density, scannability, and zero wasted vertical space. Primary workspaces should present their key structure cleanly on standard desktop viewports (`1440×900`) without unnecessary scrolling or oversized decorative chrome.
- **Calm, Distraction-Free Surfaces:** Let typography, alignment, and subtle surface elevation establish hierarchy. Avoid repetitive decorative gradients, heavy outlines, or redundant toolbars that compete with user content.
- **Dual Theme Parity:** KandidFlow strictly supports both **Dark Mode** (enabled by default via `useTheme`) and **Light Mode**. Every component, dialog, badge, and form control MUST deliver high contrast, visual harmony, and zero clipping across both themes.
- **Polish UI Copy:** All user-facing labels, buttons, empty states, tooltips, and notifications MUST be written in Polish.
- **Central Color Token Source:** All application colors live in `frontend/src/theme/palette.js`, with a single `ACCENT_COLOR` constant (currently `#00BFFF`). `tailwind.config.js` automatically derives the `brand-50`..`brand-950` scale and injects all `:root` / `.dark` CSS variables (including `--primary`, `--ring`, `--kf-panel-glow`, scrollbar colors, and Typst hover variables). Never hardcode ad-hoc hex colors or `indigo-*` classes in components — always use `brand-*` or semantic CSS tokens.

---

## 2. Color Palette, Surface Elevation & Density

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
- **Base Radius:** `--radius: 1rem` (`rounded-xl` for compact tiles/cards and controls, `rounded-2xl` for large modals and overlays).

### Flat Panel Hierarchy & Compact Spacing
- **Single-Level Rule:** Use **one level of panels** over the root canvas. Avoid overusing panels and NEVER nest elevated panels inside other panels (e.g., card inside card, box inside panel).
- **Internal Grouping:** Organize content inside a panel using disciplined spacing, typography hierarchy, grid alignment, or subtle single-axis dividers (`border-t` / `border-b`) instead of wrapped sub-panels or extra bordered boxes.
- **Exception:** Compact interactive controls (buttons, inputs, selects, segmented switches, pills/badges, chips) and temporary overlays (dropdowns, tooltips, modals) are not treated as nested content panels.
- **Compact Spacing Scale:** Keep padding tight and consistent so more content remains visible at once:
  - List tiles & collapsible entry rows: `px-3 py-2` to `px-3.5 py-2.5` with `rounded-xl` and `space-y-1.5`–`space-y-2` vertical rhythm.
  - Standard form / settings panels: `p-4` (`space-y-3`–`space-y-3.5`).
  - Modals: balanced top header padding (`px-5 pt-5 pb-3.5` or `px-6 pt-5 pb-4`) so headings breathe without excessive vertical bloat. Never use undefined spacing tokens (such as `py-4.5`).
- **Clean Alignment:** Align panel and row titles flush with the left content edge (no decorative pencil/edit icons before editable inline titles).

### Restrained Use of `.kf-panel-glow`
- **Default to Clean Flat Panels:** Do **NOT** apply `.kf-panel-glow` to stacked list tiles, repeating section/entry cards, settings panels, or compact editors — repeated accent gradients down a column create visual fatigue and reduce scannability (especially in Light Mode).
- **Allowed Scope:** Reserve `.kf-panel-glow` strictly for rare, singular focal surfaces (such as a standalone hero summary card or primary detail modal header) where a soft top-corner accent adds hierarchy without repeating. When used, it includes `background-clip: padding-box` so the gradient never bleeds through `1px` semi-transparent / `dark:border-transparent` rounded borders.

---

## 3. Dark Mode Structural Rules

### 3.1 Borderless Dark Mode Panels & Containers
- All primary panels, cards, widgets, and modal containers MUST use `dark:border-transparent` instead of visible borders (`dark:border-neutral-800`).
- **Always use `dark:border-transparent`, never `dark:border-0`** — this preserves exact `1px` box-model geometry and eliminates layout shift when toggling between Light and Dark modes.

### 3.2 Zero Style Leakage & Explicit Dark States
- Never rely on implicit inheritance from Light Mode. Every interactive state (`hover:`, `focus:`, `active:`, `disabled:`, checked/unchecked toggle branches) MUST declare an explicit `dark:` variant whenever styles diverge.
- In segmented controls, multi-position switches, and buttons, **every branch** (including "off" and disabled states) MUST explicitly define a dark background (e.g., `dark:bg-neutral-800` or `dark:bg-neutral-900`) to prevent accidental fallback to light backgrounds (`bg-white`).
- Strictly use standard Tailwind v3 tokens or validated arbitrary brackets (`[...]`). Never invent non-existent classes (e.g., `w-18`, `dark:bg-neutral-850`) unless explicitly defined in `tailwind.config.js`.

### 3.3 Subdued Dark Mode Hover Contrasts
- Interactive list items and table rows in Dark Mode MUST use subtle hover tints (`dark:hover:bg-neutral-800/35` to `dark:hover:bg-neutral-800/65`), avoiding harsh high-contrast gray flashes.

---

## 4. Layout Architecture & Interaction Patterns

### 4.1 2-Level Drill-Down for Structured Editors
- Avoid tall, multi-level vertically stacked accordions when editing collections of rich blocks. Prefer a clean **2-level workflow**:
  - **Level 1 (Overview):** Compact, lightweight standalone tiles with **static titles** (non-editable on the overview level), concise summary pills, and always-visible primary actions (e.g., AI refine, delete). Clicking anywhere on the tile (outside action buttons / drag handle) drills into Level 2.
  - **Level 2 (Focused Detail):** Minimalist pinned context header (`← Back`, inline-editable title, contextual actions) dedicating full pane width to the active item's form — no redundant dropdown jump bars or extra tab rows.
- Small, global metadata blocks (e.g., document header & contact info) may live directly on Level 1 as a single compact collapsible card (collapsed by default) rather than requiring a separate drill-down level.

### 4.2 Pinned Navigation & Persistent Status
- **Pinned Pane Headers:** Mode tabs (e.g., *Treść i układ* / *Stylizacja* / *Audyt AI*) and Level 2 context bars MUST stay pinned above the scrollable body (`flex-col` container with a `shrink-0` header and `flex-1 overflow-y-auto` content area) so navigation never scrolls out of reach.
- **Persistent Auto-Save Feedback:** Views with automatic saving MUST display a constant, discreet status pill in the top bar (`Zapisano` at rest, `Zapisywanie…` during saves, clickable `Błąd zapisu — Ponów` on failure) so persistence state is always unmistakable.

### 4.3 Collapsible Multi-Entry Lists
- Lists of structured multi-field entries (e.g., Experience, Projects, Education, Skills categories, Certificates) MUST render as compact collapsible rows:
  - **Default State:** All entries start **collapsed** upon opening the view for an instant scannable overview. Exceptions: adding a new entry or jumping to a specific entry (e.g., clicking on a live preview) automatically expands that entry.
  - **Multi-Expand:** Allow any number of entries to stay expanded simultaneously.
  - **Minimal Entry Header:** Display only the expand chevron + entry name, reorder controls (`↑` / `↓`), and delete button (`Trash2`). Clicking the header row toggles expansion.

### 4.4 Safe Destructive Actions
- All destructive deletions (entire sections, presets, or individual structured entries) MUST prompt for confirmation via `useConfirm` (`ConfirmDialog` anchored to the trigger button with `toAnchorRect`). Never permanently delete user content on a single accidental click.

### 4.5 Zero-Shift, Inertia-Free Drag & Drop
- **Zero Layout Shift:** Lifting or dragging an item MUST NOT inject temporary container padding, dashed wrapper frames, or borders that shift surrounding elements. Indicate drop targets purely via non-shifting color/text accents (e.g., highlighting the target group heading).
- **Zero Inertia:** Disable sluggish drop animations (`dropAnimation={null}` on `DragOverlay`) and avoid delayed `transition` inertia on dragged/sorted items so movement tracks the pointer cleanly 1:1 and settles immediately on release.
- **Minimalist Multi-Select:** For reorderable tile lists, support `Ctrl`/`Cmd` + click (toggle) and `Shift` + click (contiguous range) with clear accent ring selection, atomic group dragging (showing an item-count badge in `DragOverlay`), and clean dismissal via `Escape` or clicking empty background — without adding extra floating action toolbars.

---

## 5. Form Fields, Compact Controls & Focus Ergonomics

For `Input`, `Textarea`, `DateInput`, `Select`, `TagChipInput`, and custom controls:
1. **Idle Dark State:** Borderless (`dark:border-transparent`) on deep background (`dark:bg-neutral-950`).
2. **Background Stability:** Focused/active inputs in Dark Mode MUST keep the exact same background shade (`dark:focus:bg-neutral-950`) — never lighten on focus.
3. **Suppress Native Outline Flash:** Always include `outline-none focus:outline-none` in base input classes to eliminate the browser's default `-webkit-focus-ring-color` flash on mousedown.
4. **Accent Focus Glow:** Active focus states in Dark Mode MUST activate the centralized `brand` accent ring:
   ```text
   transition-colors dark:focus:border-brand-500/50 dark:focus:ring-2 dark:focus:ring-brand-500/40
   ```
5. **Inline Single-Row Sliders:** Range controls in settings/styling panels MUST use a compact single-row layout on desktop (`sm:flex-row sm:items-center`): fixed-width left-aligned label (`title` tooltip for defaults/details) + `-` / slider / `+` / numeric input + unit + reset icon on the right. Pair related slider groups with compact inline segmented presets where helpful.
6. **Multi-Line Tag/Chip Inputs (`TagChipInput`):** For lists of skills, technologies, interests, or keywords, use a wrapping multi-line chip input (supporting `Enter`, comma `,`, paste splitting, `×` chip removal, and `Backspace` deletion) rather than a single-line `<input>` that clips long comma-separated strings horizontally.

---

## 6. Motion, Scrollbars & Special Views

- **Layout Stability:** `html { overflow-y: scroll; scrollbar-gutter: stable; }` prevents horizontal jumps when opening modals or switching tabs.
- **GPU-Composited Animations:** Reuse `.kf-backdrop-in/out`, `.kf-dialog-pop-down/up/center-in/out`, and `.kf-toast-in/out` from `frontend/src/index.css`. All custom animations MUST respect `@media (prefers-reduced-motion: reduce)`.
- **Typst Live Preview:** `.typst-page-svg` uses centralized accent hover highlights (`--kf-typst-hover-fill` / `--kf-typst-hover-stroke`, derived from `ACCENT_COLOR`) for interactive `kf-target:` blocks. Clicking any target jumps directly to the matching section/entry and expands it.
- **Preview Controls:** Floating zoom widgets should have comfortable, easily clickable targets (`+`, `%`, `-`, and *Fit to Width* / *Dopasuj do szerokości*), never overlapping page counters (`Strona X z Y`), and show a loading state until initial compilation completes (no false empty-state flash).
- **Responsive CV Editor:** Desktop Split-View (compact 2-level editor left, 400ms debounced multi-page SVG preview right) collapses cleanly into mobile tabs (*Edycja* / *Podgląd*).

---

## 7. Visual Verification Protocol

Static checks (`npm run lint`, `npm run build`) cannot catch visual regressions, contrast issues, or Dark Mode style leakage. For non-trivial UI changes or `/test-menu` work:
1. Consult the `modern-web-guidance` skill before implementing complex HTML/CSS patterns (dialogs, popovers, forms, focus, scrollbars, accessibility).
2. Verify the running app in the `browser` subagent on `http://localhost:5173` (or the active frontend port):
   - Inspect both **Dark Mode** and **Light Mode** via the theme toggle.
   - Check panel borders (borderless in Dark Mode, no layout shift on toggle or drag & drop), compactness on `1440×900`, form focus states, hover states, and Polish text wrapping/clipping.
   - Confirm zero browser console errors.
