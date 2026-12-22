---
name: ui-test-page
description: Guidelines and procedure for creating, designing, and managing visual UI sandbox test pages (/test-menu, test-page-*) with standardized components, mock data isolation, and light/dark theme parity.
---

# UI Sandbox & Test Pages Development Guidelines

Use this skill whenever:
- Designing a new visual style or aesthetic variant for KandidFlow.
- Adding a new numbered test page (`test-page-<N>`).
- Referencing existing test pages in `frontend/src/components/test-views/` to evaluate design decisions or port styled components into the main application.

Always read `frontend/DESIGN_SYSTEM.md` alongside this skill so all baseline theme tokens and Dark/Light parity rules are respected.

---

## 1. Core Principles of the UI Sandbox

1. **Dedicated Testing Environment:**
   The UI sandbox allows experimenting with styling, contrast, border treatments, button outlines, and card layouts without modifying the main application views or impacting business logic.

2. **Access & Navigation:**
   - **Top Navigation Bar:** Accessible directly via the **„Testy UI”** button (with `Palette` icon) in the header.
   - **URL Route:** Accessible directly via `/test-menu` (initialized upon page load in `frontend/src/App.tsx`).
   - **Hub & Subpages:**
     - `TestMenu` (`/test-menu`) is the central navigation hub with cards and buttons to open each test page.
     - Each test page (`test-page-<N>`) must provide a back button (`← Wróć do menu testowego`) and a quick-switcher bar to hop between test pages.

3. **Strict Data Mocking & Zero DB Dependencies:**
   - **NEVER** fetch live data from the backend or database for test pages.
   - All offers and events must be imported from `frontend/src/components/test-views/mockData.ts`.
   - Mock data must strictly conform to the `JobOfferRead` TypeScript interface (`frontend/src/types/api.ts`).

4. **Bilingual Rule:**
   - Code, identifiers, component names, and developer comments must be in **English**.
   - User-facing UI labels, descriptions, and job details must be in **Polish** (e.g. *"Menu testowe stylów UI"*, *"Generuj CV"*, *"Szczegóły"*, *"Do przetworzenia"*).

5. **Theme Parity (Light & Dark Mode):**
   - Every component, border, badge, and input must be fully readable in both Light and Dark mode using Tailwind's `dark:` classes, adhering to `frontend/DESIGN_SYSTEM.md`.

---

## 2. Standardized Component Checklist (1:1 Parity)

To enable objective, side-by-side comparison between different visual styles, **every test page MUST present the exact same 6 core component sections**:

### Section 1: Style Description & Meta Header
- Numbered badge: `test-page-<N>`.
- Title of the style (e.g. *Styl Płaski z Żywymi Akcentami*, *Styl Neumorficzny*, *Styl Brutalistyczny*).
- Detailed technical description of the style (explaining shadows, border radius, border thickness, color saturation, and typography).
- Quick switcher buttons between available test pages.

### Section 2: Buttons & Actions Showcase
- **Solid Actions:** Primary action button, success/CV generation action, secondary action.
- **Button Outlines:** High-contrast outline buttons with vibrant hover fills/effects.
- **Ghost & Neutral Buttons:** Transparent buttons with subtle hover borders.
- **Sizes & States:** Small (`sm`), Medium (`md`), Large (`lg`), loading spinner state, and disabled state.

### Section 3: Toggles, Checkboxes & Form Controls
- **Interactive Toggle Switch:** Stateful boolean switch styled to match the page's aesthetic.
- **Checkboxes:** Standard form checkboxes in active and inactive states.
- **Search Input:** Text input field with search icon and style-specific focus ring/border.
- **Select Dropdown:** Styled dropdown selector.

### Section 4: Recruitment Status Badges & Tech Tags
- **Pipeline Status Badges:** Standard KandidFlow statuses using `STATUS_LABELS` (`inbox`, `ready`, `applied`, `interview`, `offer`, `rejected`).
- **Tech Stack Tags:** Saturated technology chips (e.g. `#Python`, `#React`, `#Docker`, `#Kubernetes`).

### Section 5: Hardcoded Offer Rows (Min. 3 Rows)
- Render realistic rows using `MOCK_JOB_OFFERS` from `mockData.ts`.
- Must showcase: source portal badge (`justjoin`, `nofluffjobs`, `pracuj`, `theprotocol`), role title and company name, work model badge (Zdalnie / Hybryda / Biuro) and location, salary pill, action buttons ("CV", "Szczegóły"), and clickable row selection triggering the details preview.

### Section 6: Offer Details Card Preview
- Rich card preview showing: company & position header with salary tag, AI Role Summary block, must-have requirements checklist, and action footer ("Edytuj ofertę", "Generuj dedykowane CV").

---

## 3. Step-by-Step: Adding a New Test Page (`test-page-<N>`)

Inspect `frontend/src/components/test-views/` to determine the next available number `<N>`, then follow this procedure:

### Step 3.1: Create the Test Page Component
Create `frontend/src/components/test-views/TestPage<N>.tsx` implementing the 6 required sections with standard props:
```tsx
interface TestPage<N>Props {
  onBackToMenu: () => void;
  onSwitchPage: (pageId: TestSubPage) => void;
}
```

### Step 3.2: Update Container Subpage Types & Routing
In `frontend/src/components/test-views/TestViewsContainer.tsx`:
1. Expand the `TestSubPage` union type with `"test-page-<N>"`.
2. Add conditional rendering for `currentSubPage === "test-page-<N>"`.

### Step 3.3: Register in the Test Menu Hub
In `frontend/src/components/test-views/TestMenu.tsx`:
1. Add a new card in the grid for `test-page-<N>` with style title, Polish description, aesthetic tags, and button calling `onSelectPage("test-page-<N>")`.

### Step 3.4: Update Quick Switchers in Existing Pages
Ensure the top quick-switcher bar across all existing test pages includes the new `test-page-<N>` button.

### Step 3.5: Verify Static Gates & Visual Rendering
1. Run both frontend Docker gates defined in the `docker-check` skill (`npm run lint`, `npm run build`).
2. Follow the Visual Verification Protocol in `frontend/DESIGN_SYSTEM.md` (inspect `/test-menu` and `test-page-<N>` in both Dark and Light Mode via the `browser` subagent).

---

## 4. Porting a Chosen Test Style to the Main App

When the user decides to adopt a test style (e.g. *"Zastosuj styl z test-page-1 do całej aplikacji"*):
1. Identify the specific UI primitives corresponding to the approved style (`Button.tsx`, `Card.tsx`, `Badge.tsx`, `JobListView.tsx`, etc.).
2. Update `frontend/DESIGN_SYSTEM.md` if any design token or rule changes.
3. Propose an implementation plan artifact updating these base components systematically.
4. Verify both Light and Dark modes across all main tabs (`list`, `kanban`, `archive`, `analytics`) via the `browser` subagent.
