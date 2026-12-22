# Extension Architecture & Conventions (`extension/`)

## Tech Stack & Invariants
- **Stack:** Chromium Extension Manifest v3, Vanilla JavaScript, CSS (zero bundlers/npm).
- **Contract Alignment:** Inspect `backend/app/schemas/inbox.py` directly; outgoing payloads must strictly match `ExtractedJobPayload`.
- **MV3 Security & CORS Separation:**
  - `src/content.js` & `src/extractors/*.js`: Run in page context ONLY to inspect DOM, canonicalize URLs (strip tracking params), and respond to `chrome.runtime.onMessage`. Zero network requests (`fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`).
  - `popup.js` / `src/background.js`: Execute all HTTP calls (`GET /api/v1/inbox/check` and `POST /api/v1/inbox`) using `server_url` and `api_token` from `chrome.storage.local`.
- **Extractors (Strategy Pattern in `extension/src/extractors/`):**
  - Portal modules (`justjoin.js`, `pracuj.js`, `nofluffjobs.js`, `linkedin.js`, `theprotocol.js`) registered in `src/content.js` and `manifest.json`.
  - `fallback.js`: Sanitizing fallback stripping `script`, `style`, `nav`, `footer`, and cookie banners to extract `<main>` or `<article>`.
- **Popup UI:** Polish UI labels ("Zapisz ofertę"), duplicate warning indicator, custom note input, and settings view.

## Skills & Quality Gates
- Use the `extractor-test` skill when debugging, modifying, or adding DOM extractors.
- Run `python3 .agents/skills/extractor-test/scripts/check_extractors.py --js-syntax` and validate extracted payloads against `ExtractedJobPayload` (and live DOM fixtures via `browser` when changing selectors).
