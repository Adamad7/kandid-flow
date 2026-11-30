/**
 * KandidFlow — Just Join IT Extractor Strategy
 * Targets: justjoin.it
 */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.KandidFlow = root.KandidFlow || {};
    root.KandidFlow.extractors = root.KandidFlow.extractors || {};
    root.KandidFlow.extractors.justjoin = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VERSION = "1.5.0";

  const COMPANY_BLACKLIST_REGEX =
    /^(o nas|kariera|o nas i kariera|about us|career|zobacz profil firmy|opis|opis stanowiska|o firmie|tech stack|lokalizacja|wymagania|just join it|justjoin)$/i;

  function classifySectionHeading(text) {
    if (!text || typeof text !== "string") return null;
    const clean = text.replace(/[:\-–\s]+$/g, "").trim();
    if (!clean || clean.length > 75) return null;

    if (
      /^(?:wymagania(?:\s+obowiązkowe|\s+niezbędne)?|nasze\s+wymagania|oczekujemy|czego\s+oczekujemy|kogo\s+szukamy|profil\s+kandydata|requirements|our\s+requirements|must\s+have|must-have|required(?:\s+skills)?|what\s+we\s+expect|qualifications|your\s+profile)$/i.test(
        clean
      )
    ) {
      return "must";
    }

    if (
      /^(?:mile\s+widziane|dodatkowe\s+atuty|dodatkowym\s+atutem|atuty|nice\s+to\s+have|nice-to-have|bonus(?:\s+points)?|plus|optional|preferred(?:\s+skills)?|additional\s+assets)$/i.test(
        clean
      )
    ) {
      return "nice";
    }

    if (
      /^(?:oferujemy|co\s+oferujemy|to\s+oferujemy|benefity|nasza\s+oferta|dlaczego\s+warto|we\s+offer|what\s+we\s+offer|our\s+offer|benefits|perks|benefits\s*(?:&|and)\s*perks|why\s+join\s+us)$/i.test(
        clean
      )
    ) {
      return "benefits";
    }

    if (
      /^(?:obowiązki|zakres\s+obowiązków|twój\s+zakres\s+obowiązków|zadania|responsibilities|key\s+responsibilities|your\s+role|role\s+overview|what\s+you(?:'ll|\s+will)\s+do|about\s+(?:the\s+)?(?:project|role|team))$/i.test(
        clean
      )
    ) {
      return "responsibilities";
    }

    return null;
  }

  function isBlacklistedCompany(name) {
    if (!name || typeof name !== "string") return true;
    const trimmed = name.trim();
    if (!trimmed) return true;
    const lower = trimmed.toLowerCase();
    if (lower.includes("just-join-it") || lower.includes("o nas i kariera")) {
      return true;
    }
    return COMPANY_BLACKLIST_REGEX.test(trimmed);
  }

  function extractJustJoin() {
    const utils = (window.KandidFlow && window.KandidFlow.utils) || {};
    const canonicalUrl = utils.getCanonicalUrl
      ? utils.getCanonicalUrl(document, window.location.href)
      : (utils.canonicalizeUrl ? utils.canonicalizeUrl(window.location.href) : window.location.href);

    const matchedSelectors = [];
    const ldData = utils.getJobPostingJsonLd ? utils.getJobPostingJsonLd(document) : null;
    if (ldData) {
      matchedSelectors.push('script[type="application/ld+json"]');
    }

    // 1. Role Title
    let title = null;
    const titleCandidates = [
      'h1[class*="offer-title"]',
      '[data-test-id="offer-title"]',
      'h1',
      'div[class*="offer-title"]',
    ];
    for (const sel of titleCandidates) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) {
        title = utils.cleanText(el.textContent);
        matchedSelectors.push(sel);
        break;
      }
    }
    if (!title && ldData && ldData.title) {
      title = utils.cleanText(ldData.title);
    }
    if (!title && document.title) {
      title = utils.cleanText(document.title.split("-")[0]);
    }

    // 2. Company Name
    let company = null;

    // 2.1 Check JSON-LD (ldData.hiringOrganization) first
    if (ldData && ldData.hiringOrganization) {
      const org = ldData.hiringOrganization;
      const orgName = typeof org === "string" ? org : (org && org.name ? org.name : null);
      if (orgName) {
        const cleanedOrg = utils.cleanText ? utils.cleanText(orgName) : orgName.trim();
        const candidate = cleanedOrg.replace(/^Praca\s+/i, "").trim();
        if (candidate && !isBlacklistedCompany(candidate)) {
          company = candidate;
          matchedSelectors.push('script[type="application/ld+json"].hiringOrganization');
        }
      }
    }

    // 2.2 Refactor DOM companyCandidates and logic
    if (!company) {
      const companyCandidates = [
        '[data-test-id="company-name"]',
        'h2[class*="company-name"]',
        'a.company_all_offers_link',
        'a[href*="/brands/story/"]:not([href*="just-join-it"]) h2',
        'a[href*="/brands/story/"]:not([href*="just-join-it"])',
        'h2',
        'a[href*="/companies/"]',
        'div[class*="company-name"]',
      ];
      for (const sel of companyCandidates) {
        const el = document.querySelector(sel);
        if (el && el.textContent.trim()) {
          const rawText = utils.cleanText ? utils.cleanText(el.textContent) : el.textContent.trim();
          const candidate = rawText.replace(/^Praca\s+/i, "").trim();
          if (candidate && !isBlacklistedCompany(candidate)) {
            company = candidate;
            matchedSelectors.push(sel);
            break;
          }
        }
      }
    }

    // 2.3 Fallback to document.title
    if (!company && document.title) {
      const titleParts = document.title.split(" - ");
      if (titleParts.length > 1) {
        const titleCandidate = titleParts.slice(1).join(" - ");
        const cleanedTitle = utils.cleanText ? utils.cleanText(titleCandidate) : titleCandidate.trim();
        const candidate = cleanedTitle.replace(/^Praca\s+/i, "").trim();
        if (candidate && !isBlacklistedCompany(candidate)) {
          company = candidate;
          matchedSelectors.push("document.title.company");
        }
      }
    }

    // 3. Salary (supports multi-contract salary cards)
    let salaryRaw = null;
    let salaryMin = null;
    let salaryMax = null;
    let salaryCurrency = "PLN";
    let salaryPeriod = "month";
    const detectedContracts = [];

    const addContractMatches = (rawText) => {
      if (!rawText || !utils.detectContractType) return;
      const detected = utils.detectContractType(rawText);
      if (detected) {
        for (const part of detected.split(/\s*\/\s*/)) {
          if (part && !detectedContracts.includes(part)) {
            detectedContracts.push(part);
          }
        }
      }
    };

    const salaryCandidates = [
      '[data-test-id="offer-salary"]',
      'div[class*="salary"]',
      'span[class*="salary"]',
    ];
    for (const sel of salaryCandidates) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        if (!el || !el.textContent.trim()) continue;
        const text = utils.cleanText ? utils.cleanText(el.textContent) : el.textContent.trim();
        addContractMatches(text);
        if (!salaryRaw && /pln|zł|eur|usd|gbp|chf|b2b|uop|net|gross|\d{3,}/i.test(text)) {
          const parsed = utils.parseSalary
            ? utils.parseSalary(text)
            : { raw: text, min: null, max: null, currency: "PLN", period: "month" };
          if (parsed.min != null || parsed.max != null || /\d{2,}/.test(text)) {
            salaryRaw = parsed.raw;
            salaryMin = parsed.min;
            salaryMax = parsed.max;
            salaryCurrency = parsed.currency;
            salaryPeriod = parsed.period || "month";
            matchedSelectors.push(sel);
          }
        }
      }
      if (salaryRaw) break;
    }

    // Fallback to JSON-LD baseSalary
    if (!salaryRaw && ldData && ldData.baseSalary) {
      const parsedBs = utils.parseBaseSalary ? utils.parseBaseSalary(ldData.baseSalary) : null;
      if (parsedBs && (parsedBs.min != null || parsedBs.max != null || parsedBs.raw)) {
        salaryMin = parsedBs.min;
        salaryMax = parsedBs.max;
        salaryCurrency = parsedBs.currency || "PLN";
        salaryRaw = parsedBs.raw;
        if (parsedBs.period) {
          salaryPeriod = parsedBs.period;
        }
      }
    }

    // 4. Work Model, Locations, Experience Level & Contract Type
    let workModel = null;
    let workModelDetails = null;
    const locations = [];
    let locationRaw = null;
    let experienceLevelRaw = null;
    let contractTypeRaw = null;

    // Check JSON-LD for telecommute
    if (ldData && ldData.jobLocationType === "TELECOMMUTE") {
      workModel = "remote";
    }

    // Scan badges / chips in header
    const chipElements = document.querySelectorAll(
      '[data-test-id="offer-badge"], div[class*="mui-jikuwi"], div[class*="badge"], div[class*="chip"], div[class*="tag"]'
    );
    chipElements.forEach((badge) => {
      const txt = utils.cleanText(badge.textContent);
      if (!txt) return;

      const detected = utils.detectWorkModel ? utils.detectWorkModel(txt) : null;
      if (detected) {
        if (!workModel) {
          workModel = detected;
        }
        const hasDetails = utils.hasWorkModelDetails
          ? utils.hasWorkModelDetails(txt)
          : !/^(praca\s+)?(zdaln[a-ząćęłńóśźż]*|remote|hybryd[a-ząćęłńóśźż]*|hybrid|stacjonarn[a-ząćęłńóśźż]*|onsite|on-site)$/i.test(
              txt.trim()
            );
        if (hasDetails && !workModelDetails) {
          workModelDetails = txt;
        }
        matchedSelectors.push('div[class*="mui-jikuwi"]');
      }

      if (!experienceLevelRaw && utils.detectExperienceLevel) {
        const expDetected = utils.detectExperienceLevel(txt);
        if (expDetected) {
          experienceLevelRaw = expDetected;
          matchedSelectors.push("chip:experience");
        }
      }

      addContractMatches(txt);
    });

    if (detectedContracts.length > 0) {
      contractTypeRaw = detectedContracts.join(" / ");
    }

    if (!experienceLevelRaw && title && utils.detectExperienceLevel) {
      experienceLevelRaw = utils.detectExperienceLevel(title);
    }
    if (!experienceLevelRaw && ldData && ldData.experienceRequirements && utils.detectExperienceLevel) {
      const expStr =
        typeof ldData.experienceRequirements === "string"
          ? ldData.experienceRequirements
          : JSON.stringify(ldData.experienceRequirements);
      experienceLevelRaw = utils.detectExperienceLevel(expStr);
    }

    if (!contractTypeRaw && ldData && ldData.employmentType && utils.detectContractType) {
      const empStr = Array.isArray(ldData.employmentType)
        ? ldData.employmentType.join(", ")
        : String(ldData.employmentType);
      contractTypeRaw = utils.detectContractType(empStr);
    }

    // Extract location: JSON-LD is cleanest and structured
    if (ldData && ldData.jobLocation) {
      const addr = ldData.jobLocation.address || {};
      const locality = addr.addressLocality || ldData.jobLocation.name;
      const street = addr.streetAddress && addr.streetAddress !== "." ? addr.streetAddress : null;
      if (locality && locality !== ".") {
        const cleanLocality = utils.cleanLocationText ? utils.cleanLocationText(locality) : locality.trim();
        if (cleanLocality) {
          locationRaw = street ? `${street}, ${cleanLocality}` : cleanLocality;
          locations.push(cleanLocality);
          matchedSelectors.push('script[type="application/ld+json"].jobLocation');
        }
      }
    }

    // Also check location pin in DOM
    const locationPinEl = document.querySelector(
      'svg.lucide-map-pin, [class*="lucide-map-pin"], [data-test-id="offer-location"]'
    );
    if (locationPinEl) {
      const container = locationPinEl.closest('div[tabindex="0"]') || locationPinEl.parentElement;
      if (container) {
        const clone = container.cloneNode(true);
        const chevrons = clone.querySelectorAll('svg, [class*="chevron"]');
        chevrons.forEach((c) => c.remove());
        const locText = utils.cleanLocationText
          ? utils.cleanLocationText(clone.textContent)
          : utils.cleanText(clone.textContent).replace(/^[.,\s]+/, "").trim();
        if (locText && locText !== "." && !locationRaw) {
          locationRaw = locText;
          matchedSelectors.push('svg.lucide-map-pin');
        }
        if (locText && locText !== ".") {
          const parts = locText
            .split(/[,;/+]+/)
            .map((s) => (utils.cleanLocationText ? utils.cleanLocationText(s) : s.trim()))
            .filter((s) => s.length > 1 && s !== "." && !/^\d+/.test(s));
          for (const p of parts) {
            if (!locations.includes(p)) locations.push(p);
          }
        }
      }
    }

    if (locationRaw) {
      const parts = locationRaw
        .split(/[,;/+]+/)
        .map((s) => (utils.cleanLocationText ? utils.cleanLocationText(s) : s.trim()))
        .filter((s) => s.length > 1 && s !== "." && !/^\d+/.test(s));
      for (const p of parts) {
        if (!locations.includes(p)) locations.push(p);
      }
      if (!workModel && utils.detectWorkModel) {
        workModel = utils.detectWorkModel(locationRaw);
      }
    }

    // 5. Tech Stack (kept strictly separate from requirements_raw)
    const mustHave = [];
    const niceToHave = [];
    const benefits = [];
    const requirements = [];
    const fallbackBullets = [];
    const techStack = [];

    const pushUnique = (arr, raw, minLen = 2, maxLen = 400) => {
      if (!raw) return;
      const clean = utils.cleanText(raw);
      if (clean && clean.length >= minLen && clean.length <= maxLen && !arr.includes(clean)) {
        arr.push(clean);
      }
    };

    // Modern JustJoin Tech stack extraction
    const headings = document.querySelectorAll("h2, h3, h4");
    headings.forEach((h) => {
      const hText = (h.textContent || "").trim();
      if (/tech\s*stack|stos\s+technologiczny/i.test(hText)) {
        matchedSelectors.push('h3:contains("Tech stack")');
        const container = h.parentElement || h.closest("section") || h.nextElementSibling;
        if (container) {
          // Skills are represented with h4/h5 (name) and optional span (level)
          const skillCards = container.querySelectorAll('li, div[class*="MuiBox-root"]');
          skillCards.forEach((card) => {
            const nameEl =
              card.querySelector('h4, h5, span[class*="name"]') ||
              (card.matches && card.matches("h4, h5") ? card : null);
            if (nameEl) {
              const ariaName = (nameEl.getAttribute("aria-label") || "").trim();
              const textName = utils.cleanText(nameEl.textContent);
              const sName = ariaName || textName;
              if (sName && sName.length > 0 && sName.length < 60 && !/tech\s*stack/i.test(sName)) {
                const levelEl = card.querySelector(
                  'span[class*="MuiTypography-root"], span[class*="subtitle5"], span[class*="level"], span'
                );
                let sLevel = null;
                if (levelEl && levelEl !== nameEl) {
                  const lText = utils.cleanText(levelEl.textContent);
                  if (lText && lText !== sName && lText.length < 30) {
                    sLevel = lText;
                  }
                }
                const fullSkill = sLevel ? `${sName} (${sLevel})` : sName;
                if (!techStack.includes(fullSkill)) {
                  techStack.push(fullSkill);
                }
              }
            }
          });
        }
      }
    });

    // Also check older JustJoin skill tags
    const legacySkillContainers = document.querySelectorAll(
      '[data-test-id="offer-skills"] div[class*="skill"], div[class*="skills"] div[class*="item"], div[class*="SkillTag"]'
    );
    legacySkillContainers.forEach((skill) => {
      const nameEl = skill.querySelector('h6, span, div[class*="name"]') || skill;
      const levelEl = skill.querySelector('span[class*="level"], div[class*="level"]');
      const name = utils.cleanText(nameEl.textContent);
      const level = levelEl ? utils.cleanText(levelEl.textContent) : null;
      if (name && !/tech\s*stack/i.test(name)) {
        const fullSkill = level ? `${name} (${level})` : name;
        if (!techStack.includes(fullSkill)) {
          techStack.push(fullSkill);
        }
      }
    });

    // 6. Job Description & Section Classification (Wymagania/Requirements, Mile widziane/Nice to have, Oferujemy/Benefits)
    let descriptionHtml = null;
    let descriptionText = "";

    function extractCategorizedFromRoot(rootNode) {
      if (!rootNode) return;
      let currentCategory = "none";

      function walkNode(node) {
        if (!node || node.nodeType !== 1) return;
        const tag = (node.tagName || "").toLowerCase();

        if (tag === "ul" || tag === "ol") {
          const items = node.querySelectorAll("li");
          items.forEach((li) => {
            const txt = utils.cleanText(li.textContent);
            if (!txt || txt.length < 3 || txt.length > 400) return;
            if (currentCategory === "must") {
              pushUnique(mustHave, txt);
            } else if (currentCategory === "nice") {
              pushUnique(niceToHave, txt);
            } else if (currentCategory === "benefits") {
              pushUnique(benefits, txt);
            } else if (currentCategory === "none") {
              pushUnique(fallbackBullets, txt);
            }
          });
          return;
        }

        if (/^h[1-6]$/.test(tag)) {
          const cat = classifySectionHeading(utils.cleanText(node.textContent));
          if (cat) currentCategory = cat;
          return;
        }

        if (tag === "p") {
          const innerList = node.querySelector("ul, ol");
          if (!innerList) {
            const cat = classifySectionHeading(utils.cleanText(node.textContent));
            if (cat) {
              currentCategory = cat;
              return;
            }
          }
        }

        // Check bold/strong direct heading inside div without nested block children
        const hasBlockChildren =
          node.querySelector && node.querySelector("p, ul, ol, h1, h2, h3, h4, h5, h6, div");
        if (!hasBlockChildren) {
          const cat = classifySectionHeading(utils.cleanText(node.textContent));
          if (cat) {
            currentCategory = cat;
            return;
          }
        }

        const children = node.children || [];
        for (let i = 0; i < children.length; i++) {
          walkNode(children[i]);
        }
      }

      walkNode(rootNode);
    }

    // Find "Opis stanowiska" / "Job description" section (first match wins)
    let opisContainer = null;
    headings.forEach((h) => {
      if (opisContainer) return;
      const hText = (h.textContent || "").trim();
      if (
        /^(?:opis\s+stanowiska|job\s+description|offer\s+description|description|o\s+ofercie|o\s+projekcie)$/i.test(
          hText
        ) ||
        /(?:opis\s+stanowiska|job\s+description)/i.test(hText)
      ) {
        matchedSelectors.push(`heading:contains("${hText}")`);
        opisContainer =
          h.nextElementSibling ||
          (h.parentElement ? h.parentElement.nextElementSibling : null) ||
          h.parentElement;
      }
    });

    if (opisContainer) {
      extractCategorizedFromRoot(opisContainer);

      const sanitized = utils.sanitizeDomNode ? utils.sanitizeDomNode(opisContainer) : opisContainer.cloneNode(true);
      descriptionHtml = sanitized.innerHTML;
      descriptionText = utils.elementToStructuredText
        ? utils.elementToStructuredText(sanitized)
        : sanitized.textContent.trim();
    } else {
      // Fallback description candidates when "Opis stanowiska" heading is absent
      const descCandidates = [
        '[data-test-id="offer-description"]',
        'div[class*="description"]',
        'div[class*="offer-content"]',
        "main",
        "article",
      ];
      for (const sel of descCandidates) {
        const el = document.querySelector(sel);
        if (el && el.innerHTML.trim().length > 100) {
          extractCategorizedFromRoot(el);
          const cleanedNode = utils.sanitizeDomNode ? utils.sanitizeDomNode(el) : el.cloneNode(true);
          descriptionHtml = cleanedNode.innerHTML;
          descriptionText = utils.elementToStructuredText
            ? utils.elementToStructuredText(cleanedNode)
            : cleanedNode.textContent.trim();
          matchedSelectors.push(sel);
          break;
        }
      }
    }

    // Also scan standalone top-level headings outside Opis stanowiska (Wymagania, Mile widziane, Oferujemy)
    headings.forEach((h) => {
      const cat = classifySectionHeading(utils.cleanText(h.textContent));
      if (!cat || cat === "responsibilities") return;
      const secContainer =
        h.nextElementSibling ||
        (h.parentElement ? h.parentElement.nextElementSibling : null) ||
        h.parentElement;
      if (!secContainer) return;
      const items = secContainer.querySelectorAll("li");
      items.forEach((li) => {
        const txt = utils.cleanText(li.textContent);
        if (!txt || txt.length < 3 || txt.length > 400) return;
        if (cat === "must") pushUnique(mustHave, txt);
        else if (cat === "nice") pushUnique(niceToHave, txt);
        else if (cat === "benefits") pushUnique(benefits, txt);
      });
    });

    if (mustHave.length > 0 || niceToHave.length > 0) {
      for (const item of mustHave) pushUnique(requirements, item);
      for (const item of niceToHave) pushUnique(requirements, item);
    } else {
      for (const item of fallbackBullets) pushUnique(requirements, item);
    }

    // Fallback to JSON-LD description if text is still empty
    if (!descriptionText && ldData && ldData.description) {
      descriptionText = utils.cleanText(ldData.description);
      descriptionHtml = `<p>${descriptionText}</p>`;
    }

    // Application Deadline
    const applicationDeadline = utils.extractDeadline ? utils.extractDeadline(document, ldData) : null;
    if (applicationDeadline) {
      matchedSelectors.push("deadline");
    }

    return {
      source_url: canonicalUrl,
      source_portal: "justjoin",
      title: title || (document.title ? document.title.split("-")[0].trim() : "Oferta pracy"),
      company: company,
      location_raw: locationRaw,
      locations: locations.length > 0 ? Array.from(new Set(locations)) : (locationRaw ? [locationRaw] : []),
      work_model: workModel,
      work_model_details: workModelDetails,
      salary_raw: salaryRaw,
      salary_min: salaryMin,
      salary_max: salaryMax,
      salary_currency: salaryCurrency,
      salary_period: salaryPeriod,
      description_html: descriptionHtml,
      description_text: descriptionText,
      requirements_raw: Array.from(new Set(requirements)),
      must_have_raw: Array.from(new Set(mustHave)),
      nice_to_have_raw: Array.from(new Set(niceToHave)),
      tech_stack_raw: Array.from(new Set(techStack)),
      benefits_raw: Array.from(new Set(benefits)),
      experience_level_raw: experienceLevelRaw,
      contract_type_raw: contractTypeRaw,
      application_deadline: applicationDeadline,
      custom_metadata: {
        page_title: document.title,
        extracted_at: new Date().toISOString(),
        extractor_version: VERSION,
        raw_selectors: matchedSelectors,
        extra_info: "Extracted via JustJoinIT strategy",
      },
    };
  }

  return extractJustJoin;
});
