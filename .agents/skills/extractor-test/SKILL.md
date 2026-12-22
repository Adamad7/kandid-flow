---
name: extractor-test
description: Validate and debug Chromium extension DOM extractors against sample portal HTML snapshots in extension/example_offers/. Use when portal DOM structures change, new portals are added, or extraction fails.
---

# Extension DOM Extractor Testing & Validation Skill

Use this skill when developing, refactoring, or fixing portal extractors in `extension/src/extractors/`.

## 1. Authoritative Sources
- **Extractor Strategies:** `extension/src/extractors/` (one module per portal plus `fallback.js`), orchestrated by `extension/src/content.js` and declared in `extension/manifest.json`.
- **HTML Regression Fixtures:** `extension/example_offers/` (named `<portal>_*.html`). When a portal alters its DOM layout, save a fresh HTML snapshot here as a regression benchmark.
- **Payload Contract (Single Source of Truth):** Always inspect `ExtractedJobPayload` and `ExtractorDiagnosticMetadata` directly in `backend/app/schemas/inbox.py`. Do not rely on duplicated schema copies.

## 2. Automated Verification Script
Run the bundled validator (Python stdlib on host; optional Docker checks for JS syntax & Pydantic contract):

```bash
# Static manifest, registration, MV3 isolation, and HTML fixture health (title + JSON-LD)
python3 .agents/skills/extractor-test/scripts/check_extractors.py

# Include Docker Node.js syntax check (`node --check`) across all extension/**/*.js files
python3 .agents/skills/extractor-test/scripts/check_extractors.py --js-syntax

# Validate a captured JSON payload against Pydantic ExtractedJobPayload inside Docker
python3 .agents/skills/extractor-test/scripts/check_extractors.py --validate-payload /path/to/payload.json
```

`check_extractors.py` verifies:
1. `extension/manifest.json` is valid JSON and all declared content scripts exist on disk.
2. Every extractor in `extension/src/extractors/` (besides `fallback.js`) is wired into both `extension/manifest.json` and `extension/src/content.js`.
3. Zero forbidden network APIs (`fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`) appear in `extension/src/content.js` or `extension/src/extractors/*.js`.
4. HTML regression fixtures in `extension/example_offers/` are non-empty, contain a `<title>`, and have valid `application/ld+json` blocks.
5. With `--js-syntax`: all extension JS files pass `node --check` inside the `frontend` Docker container.

## 3. Live DOM Execution Against HTML Fixtures
Because static checks cannot verify DOM selectors at runtime, when modifying selector logic:
1. Open the target HTML fixture from `extension/example_offers/` (or live portal page) via the `browser` subagent (or a local browser tab), inject `extension/src/utils.js` + the target `extension/src/extractors/<portal>.js`, and execute `await window.KandidFlow.extractors.<portal>()`.
2. Save the resulting JSON payload to scratch and validate it with:
   ```bash
   python3 .agents/skills/extractor-test/scripts/check_extractors.py --validate-payload <payload.json>
   ```

## 4. Quality Rules for Extractors
1. **URL Canonicalization:** Strip query tracking parameters (`utm_*`, `searchId`, `trackingId`, `refId`, `trackingCode`, `spm`) via `window.KandidFlow.utils`.
2. **Noise Removal:** Strip `<script>`, `<style>`, `<nav>`, `<footer>`, cookie consent banners, and social widgets before extracting text.
3. **Resilience:** Prefer `application/ld+json` (`JobPosting`), `data-test*`, semantic tags (`<article>`, `<main>`), and ARIA labels over brittle generated CSS hash classes.
4. **Pure Vanilla JS:** Zero npm dependencies or bundlers; remain strictly Chrome Manifest v3 compliant.
