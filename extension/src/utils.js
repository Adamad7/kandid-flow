/**
 * KandidFlow — Extension Utilities
 * URL canonicalization, DOM sanitization, text processing, and salary parsing.
 */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.KandidFlow = root.KandidFlow || {};
    root.KandidFlow.utils = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Query parameter blacklist for URL normalization
  const TRACKING_PARAMS = new Set([
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "searchid",
    "search_id",
    "searchId",
    "trk",
    "trackingid",
    "tracking_id",
    "refid",
    "ref_id",
    "refId",
    "fbclid",
    "gclid",
    "gclsrc",
    "dclid",
    "source",
    "origin",
    "originalSubdomain",
    "ref",
    "context",
    "spm",
    "mc_cid",
    "mc_eid",
    "_hsenc",
    "_hsmi",
    "gad_source",
    "gbraid",
    "wbraid",
    "sub_id",
    "aff_id",
    "click_id",
    "ebp",
    "recommendedflavor",
    "position",
    "pagenum",
    "alternatechannel",
    "lipi",
    "isjobsearch",
  ]);

  /**
   * Decodes basic HTML entities commonly found in text elements or attributes.
   *
   * @param {string} str - Raw string with possible HTML entities
   * @returns {string} Decoded string
   */
  function decodeHtmlEntities(str) {
    if (!str || typeof str !== "string") return "";
    return str
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&nbsp;/g, " ");
  }

  /**
   * Extracts canonical URL from link[rel="canonical"] if present,
   * otherwise canonicalizes the given fallback URL.
   *
   * @param {Document} doc - DOM Document
   * @param {string} fallbackUrl - Fallback URL (e.g. window.location.href)
   * @returns {string} Clean canonical URL
   */
  function getCanonicalUrl(doc, fallbackUrl) {
    try {
      if (doc && doc.querySelector) {
        const canonicalLink = doc.querySelector('link[rel="canonical"]');
        if (canonicalLink) {
          const href = canonicalLink.getAttribute("href");
          if (href && href.startsWith("http")) {
            return canonicalizeUrl(href);
          }
        }
      }
    } catch {
      // Fall through to fallback
    }
    return canonicalizeUrl(fallbackUrl);
  }

  /**
   * Safely searches DOM for application/ld+json scripts containing JobPosting schema.
   *
   * @param {Document} doc - DOM Document
   * @returns {object | null} JobPosting JSON object if found, or null
   */
  function getJobPostingJsonLd(doc) {
    if (!doc || !doc.querySelectorAll) return null;
    try {
      const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
      for (const s of scripts) {
        const content = (s.textContent || "").trim();
        if (!content) continue;
        try {
          const parsed = JSON.parse(content);
          if (parsed && (parsed["@type"] === "JobPosting" || parsed["@type"] === "jobPosting")) {
            return parsed;
          }
          if (Array.isArray(parsed)) {
            const found = parsed.find((item) => item && (item["@type"] === "JobPosting" || item["@type"] === "jobPosting"));
            if (found) return found;
          }
          if (parsed && Array.isArray(parsed["@graph"])) {
            const found = parsed["@graph"].find((item) => item && (item["@type"] === "JobPosting" || item["@type"] === "jobPosting"));
            if (found) return found;
          }
        } catch {
          // Ignore syntax errors in other JSON scripts
        }
      }
    } catch {
      // Ignore query errors
    }
    return null;
  }

  /**
   * Normalizes and strips marketing/tracking query parameters from job offer URLs.
   * Also handles portal-specific URL transformations (e.g., LinkedIn search to direct view).
   *
   * @param {string} rawUrl - Input raw URL
   * @returns {string} Clean canonical URL
   */
  function canonicalizeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") {
      return "";
    }

    try {
      const parsed = new URL(rawUrl.trim());

      // Special portal handling
      const host = parsed.hostname.toLowerCase();

      // LinkedIn: if user is on /jobs/search/, /jobs/search-results/, /jobs/collections/ or has currentJobId
      if (host.includes("linkedin.com")) {
        const currentJobId =
          parsed.searchParams.get("currentJobId") ||
          parsed.searchParams.get("jobId");
        if (currentJobId && /^\d+$/.test(currentJobId)) {
          return `https://www.linkedin.com/jobs/view/${currentJobId}`;
        }
        const viewMatch = parsed.pathname.match(/\/jobs\/view\/(?:[^/?#]*-)?(\d+)/);
        if (viewMatch) {
          return `https://www.linkedin.com/jobs/view/${viewMatch[1]}`;
        }
      }

      // Pracuj.pl: strip query parameters while preserving the main offer path
      if (host.includes("pracuj.pl")) {
        // e.g. /praca/senior-python-developer-warszawa,oferta,1003456789
        const cleanPath = parsed.pathname.replace(/\/+$/, "");
        return `${parsed.protocol}//${parsed.hostname}${cleanPath}`;
      }

      // Just Join IT: offers path (normalize legacy /oferta-pracy/ to /job-offer/)
      if (host.includes("justjoin.it")) {
        // e.g. /job-offer/company-role-slug, legacy /oferta-pracy/company-role-slug
        let cleanPath = parsed.pathname.replace(/\/+$/, "");
        if (cleanPath.startsWith("/oferta-pracy/")) {
          cleanPath = cleanPath.replace(/^\/oferta-pracy\//, "/job-offer/");
        }
        return `${parsed.protocol}//${parsed.hostname}${cleanPath}`;
      }

      // No Fluff Jobs: job path
      if (host.includes("nofluffjobs.com")) {
        const cleanPath = parsed.pathname.replace(/\/+$/, "");
        return `${parsed.protocol}//${parsed.hostname}${cleanPath}`;
      }

      // theprotocol.it: normalize offer path and strip tracking params
      if (host.includes("theprotocol.it")) {
        let offerSlug = "";
        if (parsed.pathname.startsWith("/szczegoly/praca/")) {
          offerSlug = parsed.pathname.replace(/^\/szczegoly\/praca\//, "").replace(/\/+$/, "");
        } else {
          const offerUrlName = parsed.searchParams.get("offerUrlName");
          if (offerUrlName) {
            offerSlug = decodeURIComponent(offerUrlName).replace(/\/+$/, "");
          }
        }
        if (offerSlug) {
          return `${parsed.protocol}//${parsed.hostname}/szczegoly/praca/${offerSlug}`;
        }
        const cleanPath = parsed.pathname.replace(/\/+$/, "");
        return `${parsed.protocol}//${parsed.hostname}${cleanPath}`;
      }

      // Generic cleanup: strip blacklisted parameters
      const paramsToKeep = new URLSearchParams();
      for (const [key, value] of parsed.searchParams.entries()) {
        if (!TRACKING_PARAMS.has(key.toLowerCase())) {
          paramsToKeep.append(key, value);
        }
      }

      const queryString = paramsToKeep.toString();
      let cleanPath = parsed.pathname;
      if (cleanPath.length > 1 && cleanPath.endsWith("/")) {
        cleanPath = cleanPath.slice(0, -1);
      }

      const searchPart = queryString ? `?${queryString}` : "";
      return `${parsed.protocol}//${parsed.hostname}${cleanPath}${searchPart}`;
    } catch {
      return rawUrl.trim();
    }
  }

  /**
   * Sanitizes single-line or multi-line text by normalizing whitespace,
   * non-breaking spaces, and HTML entities.
   *
   * @param {string} text - Raw text string
   * @returns {string} Trimmed, whitespace-collapsed string
   */
  function cleanText(text) {
    if (!text || typeof text !== "string") {
      return "";
    }
    const decoded = decodeHtmlEntities(text);
    return decoded
      .replace(/[\u00a0\u202f\u2009]/g, " ")
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n\s*\n+/g, "\n\n")
      .trim();
  }

  /**
   * Detects normalized work model ('remote', 'hybrid', 'onsite') from text.
   *
   * @param {string} text - Text mentioning work arrangements
   * @returns {'remote' | 'hybrid' | 'onsite' | null}
   */
  function detectWorkModel(text) {
    if (!text) return null;
    const lower = text.toLowerCase();

    if (
      lower.includes("remote") ||
      lower.includes("zdaln") ||
      lower.includes("100% remote") ||
      lower.includes("w pełni zdalna")
    ) {
      if (lower.includes("hybryd") || lower.includes("hybrid")) {
        return "hybrid";
      }
      return "remote";
    }

    if (
      lower.includes("hybrid") ||
      lower.includes("hybryd") ||
      lower.includes("częściowo zdalna")
    ) {
      return "hybrid";
    }

    if (
      lower.includes("on-site") ||
      lower.includes("onsite") ||
      lower.includes("stacjonarn") ||
      lower.includes("w biurze") ||
      lower.includes("office")
    ) {
      return "onsite";
    }

    return null;
  }

  const GENERIC_WORK_MODEL_REGEX =
    /^(praca\s+)?(w\s+trybie\s+|tryb\s+)?(w\s+pełni\s+|fully\s+|full\s+|100%\s+|w\s+100%\s+|częściowo\s+)?(zdaln[a-ząćęłńóśźż]*|remote|home[\s-]*office|hybryd[a-ząćęłńóśźż]*|hybrid|stacjonarn[a-ząćęłńóśźż]*|onsite|on-site|in-office|w\s+biurze|na\s+miejscu|office)(\s+(work|praca|z\s+domu|biura))?$/i;

  const GENERIC_WORK_MODEL_PHRASES = [
    /^(praca\s+)?hybrydowa[,\s]*(w\s+tym\s+)?(\()?częściowo\s+z\s+domu(\))?$/i,
    /^(praca\s+)?zdalna[,\s]*(w\s+tym\s+)?(\()?100%\s*z\s+domu(\))?$/i,
    /^(praca\s+)?stacjonarna[,\s]*(w\s+tym\s+)?(\()?w\s+biurze(\))?$/i,
    /^częściowo\s+z\s+domu$/i,
  ];

  /**
   * Checks whether the given text represents only a generic work model name without extra details.
   *
   * @param {string} text - Candidate work model text
   * @returns {boolean} True if text is purely generic
   */
  function isGenericWorkModel(text) {
    if (!text || typeof text !== "string") return true;
    const clean = text
      .trim()
      .replace(/^[\s(\[{"'„”«]+|[\s)\]}"'„”».,;:]+$/g, "")
      .trim();
    if (!clean) return true;
    if (GENERIC_WORK_MODEL_REGEX.test(clean)) return true;
    for (const phraseRegex of GENERIC_WORK_MODEL_PHRASES) {
      if (phraseRegex.test(clean)) return true;
    }
    return false;
  }

  /**
   * Determines whether the given work model text contains specific, non-generic details
   * (e.g. days per week, percentage, hours, location constraints).
   *
   * @param {string} text - Candidate work model text
   * @returns {boolean} True if the text contains specific details
   */
  function hasWorkModelDetails(text) {
    if (!text || typeof text !== "string") return false;
    const clean = text.trim();
    if (!clean) return false;
    return !isGenericWorkModel(clean);
  }

  const EXPERIENCE_LEVEL_PATTERNS = [
    [
      "Trainee",
      /(?:^|[^A-Za-z0-9_À-ž])(?:trainee|intern|internship|stażyst[aąęy]?|stazyst[aąęy]?|staż(?:e|u)?|staz(?:e|u)?|praktykant(?:ka|ki)?|praktyki)(?=$|[^A-Za-z0-9_À-ž])/i,
    ],
    [
      "Junior",
      /(?:^|[^A-Za-z0-9_À-ž])(?:junior|jr\.?|młodsz[yae]|mlodsz[yae]|początkując[yae]|entry[- ]?level)(?=$|[^A-Za-z0-9_À-ž])/i,
    ],
    [
      "Mid",
      /(?:^|[^A-Za-z0-9_À-ž])(?:mid(?:dle)?|regular|intermediate|średni\s+szczebel)(?=$|[^A-Za-z0-9_À-ž])/i,
    ],
    [
      "Senior",
      /(?:^|[^A-Za-z0-9_À-ž])(?:senior|sr\.?|starsz[yae]|ekspert(?:ka)?|expert)(?=$|[^A-Za-z0-9_À-ž])/i,
    ],
    [
      "Lead",
      /(?:^|[^A-Za-z0-9_À-ž])(?:tech\s+lead|team\s+lead|lead|lider|principal|staff|architect|architekt|head\s+of|dyrektor(?:ka)?|director)(?=$|[^A-Za-z0-9_À-ž])/i,
    ],
  ];

  /**
   * Detects normalized seniority/experience level(s) from PL/EN portal text.
   *
   * @param {string} text - Text describing seniority or experience level
   * @returns {string | null} Normalized level string (e.g. 'Junior', 'Mid / Senior') or null
   */
  function detectExperienceLevel(text) {
    if (!text || typeof text !== "string") return null;
    const clean = cleanText(text);
    if (!clean) return null;

    const matched = [];
    for (const [label, pattern] of EXPERIENCE_LEVEL_PATTERNS) {
      if (pattern.test(clean) && !matched.includes(label)) {
        matched.push(label);
      }
    }

    return matched.length > 0 ? matched.join(" / ") : null;
  }

  const CONTRACT_TYPE_PATTERNS = [
    [
      "B2B",
      /(?:^|[^A-Za-z0-9_À-ž])(?:b2b|kontrakt\s+b2b|business[- ]to[- ]business|działalność\s+gospodarcza|jdg|self[- ]?employed)(?=$|[^A-Za-z0-9_À-ž])/i,
    ],
    [
      "UoP",
      /(?:^|[^A-Za-z0-9_À-ž])(?:uop|umow[aęyą]\s+o\s+prac[ęe]|employment\s+contract|contract\s+of\s+employment|permanent\s+contract)(?=$|[^A-Za-z0-9_À-ž])/i,
    ],
    [
      "UZ",
      /(?:^|[^A-Za-z0-9_À-ž])(?:uz|umow[aęyą]\s+zleceni[ea]|mandate\s+contract|contract\s+of\s+mandate)(?=$|[^A-Za-z0-9_À-ž])/i,
    ],
    [
      "UoD",
      /(?:^|[^A-Za-z0-9_À-ž])(?:uod|umow[aęyą]\s+o\s+dzie[łl]o|contract\s+for\s+specific\s+work)(?=$|[^A-Za-z0-9_À-ž])/i,
    ],
  ];

  /**
   * Detects normalized contract type(s) (B2B, UoP, UZ, UoD) from PL/EN portal text.
   *
   * @param {string} text - Text describing contract type
   * @returns {string | null} Normalized contract type string (e.g. 'B2B / UoP') or null
   */
  function detectContractType(text) {
    if (!text || typeof text !== "string") return null;
    const clean = cleanText(text);
    if (!clean) return null;

    const matched = [];
    for (const [label, pattern] of CONTRACT_TYPE_PATTERNS) {
      if (pattern.test(clean) && !matched.includes(label)) {
        matched.push(label);
      }
    }

    return matched.length > 0 ? matched.join(" / ") : null;
  }

  /**
   * Parses compensation text into structured min/max/currency/period values.
   * Supports Polish and international currency notations (e.g. 15 000 - 22 000 PLN, 5 000 – 7 000 zł, €4,000 - €6,000, 160 - 190 PLN/godz.).
   *
   * @param {string} text - Raw salary text
   * @returns {{ raw: string | null, min: number | null, max: number | null, currency: string, period: 'month' | 'day' | 'hour' }}
   */
  function parseSalary(text) {
    if (!text || typeof text !== "string") {
      return { raw: null, min: null, max: null, currency: "PLN", period: "month" };
    }

    const raw = cleanText(text);
    if (!raw) {
      return { raw: null, min: null, max: null, currency: "PLN", period: "month" };
    }
    let currency = "PLN";

    if (/\$|USD/i.test(raw)) currency = "USD";
    else if (/€|EUR/i.test(raw)) currency = "EUR";
    else if (/£|GBP/i.test(raw)) currency = "GBP";
    else if (/CHF/i.test(raw)) currency = "CHF";
    else if (/PLN|zł/i.test(raw)) currency = "PLN";

    // Detect compensation period (hour, day, month)
    let period = "month";
    if (/(?:godz\.?|godzin[ęay]?|\/\s*h\b|\/\s*hr\b|\bhourly\b|\bhours?\b|\bhr\b|na\s+godzin)/i.test(raw)) {
      period = "hour";
    } else if (/(?:(?:^|[^A-Za-z0-9_À-ž])(?:dzie[ńn]|dziennie)(?=$|[^A-Za-z0-9_À-ž])|\/\s*d\b|\/\s*day\b|\bdaily\b|\bday\b|na\s+dzie[ńn])/i.test(raw)) {
      period = "day";
    } else if (/(?:mies\.?|miesi[aą]c|miesięczn|\bmsc\b|\/\s*m\b|\/\s*mo\b|\/\s*mies|\bmonthly\b|\bmonth\b|na\s+miesi)/i.test(raw)) {
      period = "month";
    }

    // Normalize dashes, percentages, decimal 'k' notation (e.g. 15.5k), integer 'k' notation, and decimal cents
    const normalized = raw
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/\b\d+\s*%/g, " ")
      .replace(/(\d+)[.,](\d{1,2})\s*k(?=$|[^A-Za-z0-9_])/gi, (_, intPart, decPart) =>
        String(Math.round(parseFloat(`${intPart}.${decPart}`) * 1000))
      )
      .replace(/(\d+)\s*k(?=$|[^A-Za-z0-9_])/gi, (_, n) => `${n}000`)
      .replace(/(\d+)[.,]\d{1,2}(?=$|[^\d])/g, "$1")
      .replace(/\s+/g, " ");

    const matches = normalized.match(/\b\d{1,3}(?:[ ,.]\d{3})*\b|\b\d+\b/g);

    if (!matches || matches.length === 0) {
      return { raw, min: null, max: null, currency, period };
    }

    const minThreshold = period === "hour" ? 15 : period === "day" ? 80 : 100;
    const numbers = matches
      .map((m) => parseInt(m.replace(/[ ,.]/g, ""), 10))
      .filter((n) => !isNaN(n) && n >= minThreshold);

    if (numbers.length === 0) {
      return { raw, min: null, max: null, currency, period };
    }

    if (numbers.length === 1) {
      return { raw, min: numbers[0], max: numbers[0], currency, period };
    }

    const min = Math.min(numbers[0], numbers[1]);
    const max = Math.max(numbers[0], numbers[1]);
    return { raw, min, max, currency, period };
  }

  /**
   * Strips noisy, non-content DOM elements from a cloned container.
   *
   * @param {HTMLElement} rootElement - DOM node to sanitize
   * @returns {HTMLElement} Cleaned clone of the node
   */
  function sanitizeDomNode(rootElement) {
    if (!rootElement) return document.createElement("div");

    const clone = rootElement.cloneNode(true);

    const noisySelectors = [
      "script",
      "style",
      "noscript",
      "iframe",
      "svg",
      "canvas",
      "video",
      "audio",
      "nav",
      "header",
      "footer",
      "aside",
      "form",
      "button",
      "input",
      "textarea",
      "select",
      "[role='alert']",
      "[role='banner']",
      "[role='navigation']",
      "[aria-modal='true']",
      "[class*='cookie']",
      "[id*='cookie']",
      "[class*='consent']",
      "[id*='consent']",
      "[class*='banner']",
      "[id*='banner']",
      "[class*='popup']",
      "[id*='popup']",
      "[class*='modal']",
      "[id*='modal']",
      "[class*='share']",
      "[class*='social']",
      "[class*='ad-']",
      "[class*='advert']",
      "[id*='advert']",
      "[class*='sponsored']",
    ];

    try {
      const elementsToRemove = clone.querySelectorAll(noisySelectors.join(","));
      elementsToRemove.forEach((el) => el.remove());

      // Strip attributes like inline onclick, style, etc.
      const allElements = clone.querySelectorAll("*");
      allElements.forEach((el) => {
        el.removeAttribute("style");
        el.removeAttribute("onclick");
        el.removeAttribute("onload");
        el.removeAttribute("onerror");
        // Keep meaningful links, strip javascript:
        if (el.tagName.toLowerCase() === "a") {
          const href = el.getAttribute("href") || "";
          if (href.startsWith("javascript:")) {
            el.removeAttribute("href");
          }
        }
      });
    } catch {
      // Fallback if querySelector fails
    }

    return clone;
  }

  /**
   * Extracts clean structured plain text representation from an HTML element,
   * properly preserving bullet points and paragraphs.
   *
   * @param {HTMLElement} element - Root element to format into text
   * @returns {string} Formatted text
   */
  function elementToStructuredText(element) {
    if (!element) return "";

    const lines = [];

    function walk(node, isInsideList = false) {
      if (!node) return;

      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent.trim();
        if (text) {
          lines.push(text);
        }
        return;
      }

      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = node.tagName.toLowerCase();

        if (tag === "br") {
          lines.push("\n");
          return;
        }

        if (tag === "li") {
          const bulletText = cleanText(node.textContent);
          if (bulletText) {
            lines.push(`\n• ${bulletText}\n`);
          }
          return;
        }

        if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4" || tag === "h5" || tag === "h6") {
          const headingText = cleanText(node.textContent);
          if (headingText) {
            lines.push(`\n\n### ${headingText}\n\n`);
          }
          return;
        }

        if (tag === "p" || tag === "div" || tag === "section") {
          lines.push("\n\n");
          for (const child of node.childNodes) {
            walk(child, isInsideList);
          }
          lines.push("\n\n");
          return;
        }

        for (const child of node.childNodes) {
          walk(child, isInsideList || tag === "ul" || tag === "ol");
        }
      }
    }

    walk(element);
    return cleanText(lines.join(" "));
  }

  const POLISH_MONTHS = {
    stycznia: "01",
    styczeń: "01",
    lutego: "02",
    luty: "02",
    marca: "03",
    marzec: "03",
    kwietnia: "04",
    kwiecień: "04",
    maja: "05",
    maj: "05",
    czerwca: "06",
    czerwiec: "06",
    lipca: "07",
    lipiec: "07",
    sierpnia: "08",
    sierpień: "08",
    września: "09",
    wrzesień: "09",
    października: "10",
    październik: "10",
    listopada: "11",
    listopad: "11",
    grudnia: "12",
    grudzień: "12",
  };

  /**
   * Normalizes various date string representations into YYYY-MM-DD format.
   *
   * @param {string} raw - Input raw date string
   * @returns {string | null} YYYY-MM-DD date or null
   */
  function normalizeDateToIso(raw) {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim();

    // Check ISO: 2026-11-20 or 2026-11-20T...
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }

    // Check DD.MM.YYYY or DD-MM-YYYY or DD/MM/YYYY
    const dmyMatch = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
    if (dmyMatch) {
      const day = dmyMatch[1].padStart(2, "0");
      const month = dmyMatch[2].padStart(2, "0");
      const year = dmyMatch[3];
      return `${year}-${month}-${day}`;
    }

    // Check Polish verbal month: 20 listopada 2026
    const verbalMatch = trimmed.match(/(\d{1,2})\s+([a-ząćęłńóśźż]+)\s+(\d{4})/i);
    if (verbalMatch) {
      const day = verbalMatch[1].padStart(2, "0");
      const monthKey = verbalMatch[2].toLowerCase();
      const month = POLISH_MONTHS[monthKey];
      const year = verbalMatch[3];
      if (month) {
        return `${year}-${month}-${day}`;
      }
    }

    // Try new Date(trimmed)
    try {
      const parsed = new Date(trimmed);
      if (!isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, "0");
        const d = String(parsed.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
      }
    } catch {
      // Ignore
    }

    return null;
  }

  /**
   * Extracts application deadline from JSON-LD, metadata, DOM elements, or text patterns.
   *
   * @param {Document} doc - DOM document
   * @param {object} [ldData] - Extracted JobPosting JSON-LD object
   * @param {object} [extraData] - Portal specific state/attributes (e.g. Next.js state)
   * @returns {string | null} Normalized YYYY-MM-DD date string, or null
   */
  function extractDeadline(doc, ldData, extraData) {
    if (!doc) return null;

    // 1. Check targeted DOM elements first (Pracuj, JustJoin badges/countdowns, specific data-test attributes)
    if (doc.querySelector) {
      const specificSelectors = [
        '[data-test="text-expirationDate"]',
        '[data-test-id="offer-expiration-date"]',
        '[data-test-id*="deadline"]',
        '[data-test-id*="expiration"]',
        'span[class*="labelExtraSmall"]',
        'span[class*="MuiTypography-labelExtraSmall"]',
        'time[itemprop="validThrough"]',
        'meta[property="og:expiration_time"]',
        'meta[name="expires"]',
      ];
      for (const sel of specificSelectors) {
        const el = doc.querySelector(sel);
        if (el) {
          const rawVal = el.getAttribute("content") || el.getAttribute("datetime") || el.textContent || "";
          // Check for date in text: (until 18.10.2026) or 18.10.2026
          const dMatch =
            rawVal.match(
              /(?:\(until|\(do|until|do|aplikuj do|ważna do|do dnia)[:\s]+([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}[./-][0-9]{1,2}[./-][0-9]{4})/i
            ) || rawVal.match(/\((?:until|do)\s*([0-9]{1,2}[./-][0-9]{1,2}[./-][0-9]{4})\)/i);

          if (dMatch && dMatch[1]) {
            const norm = normalizeDateToIso(dMatch[1]);
            if (norm) return norm;
          }

          const norm = normalizeDateToIso(rawVal);
          if (norm) return norm;
        }
      }
    }

    // 2. Visible text regex patterns on doc.body
    const textContent = doc.body ? (doc.body.innerText || doc.body.textContent || "") : "";
    if (textContent) {
      // Direct parenthetical: (until 18.10.2026) or (do 18.10.2026)
      const parenMatch = textContent.match(
        /\((?:until|do)\s*([0-9]{1,2}[./-][0-9]{1,2}[./-][0-9]{4}|[0-9]{4}-[0-9]{2}-[0-9]{2})\)/i
      );
      if (parenMatch && parenMatch[1]) {
        const norm = normalizeDateToIso(parenMatch[1]);
        if (norm) return norm;
      }

      // "aplikuj do 2026-11-20", "ważna do: 20.11.2026", "until 18.10.2026", "do 18.10.2026"
      const dateMatch = textContent.match(
        /(?:\(until|\(do|until|do|aplikuj do|ważna do|termin składania|termin zgłoszeń|termin aplikacji|deadline|valid until|expires)[:\s]+([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{1,2}[./-][0-9]{1,2}[./-][0-9]{4})/i
      );
      if (dateMatch && dateMatch[1]) {
        const norm = normalizeDateToIso(dateMatch[1]);
        if (norm) return norm;
      }

      // Verbal date: "ważna do 20 listopada 2026", "aplikuj do 18 października 2026"
      const verbalMatch = textContent.match(
        /(?:aplikuj do|ważna do|do dnia|do)[:\s]+(\d{1,2}\s+[a-ząćęłńóśźż]+\s+\d{4})/i
      );
      if (verbalMatch && verbalMatch[1]) {
        const norm = normalizeDateToIso(verbalMatch[1]);
        if (norm) return norm;
      }

      // Relative: "3 day left", "3 days left", "pozostało: 5 dni", "wygasa za 3 dni"
      const relativeMatch = textContent.match(
        /(?:do końca|wygasa za|pozostało|left)[:\s]+(\d+)\s*(?:dni|dzień|days|day)|(\d+)\s*(?:dni|dzień|days|day)\s*left/i
      );
      const relDays = relativeMatch ? relativeMatch[1] || relativeMatch[2] : null;
      if (relDays) {
        const days = parseInt(relDays, 10);
        if (!isNaN(days) && days > 0 && days < 365) {
          const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
          const y = target.getFullYear();
          const m = String(target.getMonth() + 1).padStart(2, "0");
          const d = String(target.getDate()).padStart(2, "0");
          return `${y}-${m}-${d}`;
        }
      }
    }

    // 3. Extra portal data attributes (Pracuj Next.js or others)
    if (extraData && typeof extraData === "object") {
      const candidates = [
        extraData.expirationDate,
        extraData.dateTo,
        extraData.offerExpirationDate,
        extraData.attributes && extraData.attributes.expirationDate,
        extraData.attributes && extraData.attributes.dateTo,
      ];
      for (const val of candidates) {
        if (val) {
          const norm = normalizeDateToIso(val);
          if (norm) return norm;
        }
      }
    }

    // 4. Fallback: JSON-LD validThrough or expires (used only when no explicit recruiter deadline is present on the page)
    if (ldData) {
      if (ldData.validThrough) {
        const norm = normalizeDateToIso(ldData.validThrough);
        if (norm) return norm;
      }
      if (ldData.expires) {
        const norm = normalizeDateToIso(ldData.expires);
        if (norm) return norm;
      }
    }

    return null;
  }

  /**
   * Safely parses Schema.org baseSalary structure into min, max, currency, period, and clean raw string.
   * Handles quantitative values where value is an object { minValue, maxValue }.
   *
   * @param {object} baseSalary - Schema.org baseSalary object
   * @returns {{ raw: string | null, min: number | null, max: number | null, currency: string, period: 'month' | 'day' | 'hour' }}
   */
  function parseBaseSalary(baseSalary) {
    if (!baseSalary || typeof baseSalary !== "object") {
      return { raw: null, min: null, max: null, currency: "PLN", period: "month" };
    }
    const val = typeof baseSalary.value === "object" && baseSalary.value !== null ? baseSalary.value : {};
    let min = null;
    let max = null;

    if (typeof baseSalary.minValue === "number") min = Math.round(baseSalary.minValue);
    else if (typeof val.minValue === "number") min = Math.round(val.minValue);
    else if (typeof baseSalary.value === "number") min = Math.round(baseSalary.value);

    if (typeof baseSalary.maxValue === "number") max = Math.round(baseSalary.maxValue);
    else if (typeof val.maxValue === "number") max = Math.round(val.maxValue);
    else if (typeof baseSalary.value === "number") max = Math.round(baseSalary.value);

    const currency = baseSalary.currency || val.unitText || "PLN";

    let period = "month";
    const rawUnit = String(val.unitText || baseSalary.unitText || "").toUpperCase();
    if (rawUnit.includes("HOUR") || rawUnit === "HUR") {
      period = "hour";
    } else if (rawUnit.includes("DAY")) {
      period = "day";
    } else if (rawUnit.includes("MONTH") || rawUnit === "MON") {
      period = "month";
    }

    let raw = null;
    if (min && max && min !== max) {
      raw = `${min.toLocaleString("pl-PL")} - ${max.toLocaleString("pl-PL")} ${currency}`;
    } else if (min) {
      raw = `${min.toLocaleString("pl-PL")} ${currency}`;
    } else if (max) {
      raw = `${max.toLocaleString("pl-PL")} ${currency}`;
    }

    return { raw, min, max, currency, period };
  }

  /**
   * Cleans location text by stripping leading/trailing dots, commas, plus-indicators, and whitespace.
   *
   * @param {string} text - Raw location text
   * @returns {string} Clean location string
   */
  function cleanLocationText(text) {
    if (!text || typeof text !== "string") return "";
    return text
      .replace(/\+\d+\s*Lokalizacj[ae]/gi, "")
      .replace(/^[.,\s;/-]+|[.,\s;/-]+$/g, "")
      .trim();
  }

  return {
    canonicalizeUrl,
    getCanonicalUrl,
    getJobPostingJsonLd,
    decodeHtmlEntities,
    cleanText,
    detectWorkModel,
    isGenericWorkModel,
    hasWorkModelDetails,
    detectExperienceLevel,
    detectContractType,
    parseSalary,
    parseBaseSalary,
    cleanLocationText,
    sanitizeDomNode,
    elementToStructuredText,
    normalizeDateToIso,
    extractDeadline,
  };
});
