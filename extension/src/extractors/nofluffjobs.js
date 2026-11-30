/**
 * KandidFlow — No Fluff Jobs Extractor Strategy
 * Targets: nofluffjobs.com
 */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.KandidFlow = root.KandidFlow || {};
    root.KandidFlow.extractors = root.KandidFlow.extractors || {};
    root.KandidFlow.extractors.nofluffjobs = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VERSION = "1.2.0";

  function extractNoFluffJobs() {
    const utils = (window.KandidFlow && window.KandidFlow.utils) || {};
    const canonicalUrl = utils.canonicalizeUrl
      ? utils.canonicalizeUrl(window.location.href)
      : window.location.href;

    const matchedSelectors = [];
    const ldData = utils.getJobPostingJsonLd ? utils.getJobPostingJsonLd(document) : null;
    if (ldData) {
      matchedSelectors.push('script[type="application/ld+json"]');
    }

    // 1. Role Title
    let title = null;
    const titleCandidates = [
      'h1.posting-details-description__title',
      '[data-cy="posting-title"]',
      'h1[class*="title"]',
      'h1',
    ];
    for (const sel of titleCandidates) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) {
        title = utils.cleanText(el.textContent);
        matchedSelectors.push(sel);
        break;
      }
    }

    // 2. Company Name
    let company = null;
    const companyCandidates = [
      'a.posting-details-description__company-badge',
      '[data-cy="Company"]',
      'a[href*="/company/"]',
      'h2.company-name',
      'h2',
    ];
    for (const sel of companyCandidates) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) {
        company = utils.cleanText(el.textContent);
        matchedSelectors.push(sel);
        break;
      }
    }

    // 3. Salary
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
      'nfj-posting-salaries',
      '[data-cy="Salary"]',
      'h4.salary',
      'span.salary',
      'div[class*="salary"]',
    ];
    for (const sel of salaryCandidates) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        if (el && el.textContent.trim()) {
          const text = utils.cleanText(el.textContent);
          addContractMatches(text);
          if (!salaryRaw) {
            const parsed = utils.parseSalary
              ? utils.parseSalary(text)
              : { raw: text, min: null, max: null, currency: "PLN", period: "month" };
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

    if (!salaryRaw && ldData && ldData.baseSalary) {
      const parsedBs = utils.parseBaseSalary ? utils.parseBaseSalary(ldData.baseSalary) : null;
      if (parsedBs && (parsedBs.min != null || parsedBs.max != null || parsedBs.raw)) {
        salaryRaw = parsedBs.raw;
        salaryMin = parsedBs.min;
        salaryMax = parsedBs.max;
        salaryCurrency = parsedBs.currency || "PLN";
        salaryPeriod = parsedBs.period || "month";
      }
    }

    // 4. Work Model, Locations, Experience Level & Contract Type
    let workModel = null;
    let workModelDetails = null;
    const locations = [];
    let locationRaw = null;
    let experienceLevelRaw = null;
    let contractTypeRaw = null;

    // Check tags / badges
    const badges = document.querySelectorAll(
      'li.posting-spec__item, [data-cy="Workplace"], [data-cy="Seniority"], [data-cy="seniority"], [data-cy="Contract"], div.posting-details-badges span, nfj-posting-item-tags'
    );
    badges.forEach((b) => {
      const txt = utils.cleanText(b.textContent);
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
      }

      if (!experienceLevelRaw && utils.detectExperienceLevel) {
        const expDetected = utils.detectExperienceLevel(txt);
        if (expDetected) {
          experienceLevelRaw = expDetected;
          matchedSelectors.push("nfj:seniority");
        }
      }

      addContractMatches(txt);
    });

    if (!experienceLevelRaw && title && utils.detectExperienceLevel) {
      experienceLevelRaw = utils.detectExperienceLevel(title);
    }

    if (detectedContracts.length > 0) {
      contractTypeRaw = detectedContracts.join(" / ");
    } else if (ldData && ldData.employmentType && utils.detectContractType) {
      const empStr = Array.isArray(ldData.employmentType)
        ? ldData.employmentType.join(", ")
        : String(ldData.employmentType);
      contractTypeRaw = utils.detectContractType(empStr);
    }

    // Locations
    const locCandidates = [
      '[data-cy="Location"]',
      'nfj-posting-locations',
      'li.posting-locations__location',
      'span[class*="location"]',
    ];
    for (const sel of locCandidates) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) {
        locationRaw = utils.cleanText(el.textContent);
        matchedSelectors.push(sel);
        const parts = locationRaw.split(/[,;/+]+/).map((s) => s.trim()).filter(Boolean);
        locations.push(...parts);
        if (!workModel && utils.detectWorkModel) {
          workModel = utils.detectWorkModel(locationRaw);
        }
        break;
      }
    }

    // 5. Must-have, Nice-to-have Requirements, Tech Stack & Benefits
    const mustHave = [];
    const niceToHave = [];
    const requirements = [];
    const techStack = [];
    const benefits = [];

    const pushUnique = (arr, raw, minLen = 2, maxLen = 350) => {
      if (!raw) return;
      const clean = utils.cleanText(raw);
      if (clean && clean.length >= minLen && clean.length <= maxLen && !arr.includes(clean)) {
        arr.push(clean);
      }
    };

    // Must-have section
    const mustSection = document.querySelector(
      'section#posting-requirements [commonpostingitem="musts"], section#posting-requirements [class*="must"], [data-cy="requirements-musts"], #posting-requirements [data-cy="musts"]'
    );
    if (mustSection) {
      const items = mustSection.querySelectorAll("li, span.ng-star-inserted, div.posting-tag, a, button");
      items.forEach((it) => {
        const val = utils.cleanText(it.textContent);
        if (val && val.length > 1) {
          pushUnique(mustHave, val);
          const prefixed = `[Must have] ${val}`;
          if (!requirements.includes(prefixed)) {
            requirements.push(prefixed);
          }
          if (val.length <= 45) {
            pushUnique(techStack, val, 1, 45);
          }
        }
      });
      matchedSelectors.push("must-requirements");
    }

    // Nice-to-have section
    const niceSection = document.querySelector(
      'section#posting-requirements [commonpostingitem="nices"], section#posting-requirements [class*="nice"], [data-cy="requirements-nices"], #posting-requirements [data-cy="nices"]'
    );
    if (niceSection) {
      const items = niceSection.querySelectorAll("li, span.ng-star-inserted, div.posting-tag, a, button");
      items.forEach((it) => {
        const val = utils.cleanText(it.textContent);
        if (val && val.length > 1) {
          pushUnique(niceToHave, val);
          const prefixed = `[Nice to have] ${val}`;
          if (!requirements.includes(prefixed)) {
            requirements.push(prefixed);
          }
          if (val.length <= 45) {
            pushUnique(techStack, val, 1, 45);
          }
        }
      });
      matchedSelectors.push("nice-requirements");
    }

    // Explicit tech stack tags if present
    const techTags = document.querySelectorAll(
      '[data-cy="tech-stack"] span, [data-cy="tech-stack"] li, section#posting-requirements div.posting-tag, section#posting-requirements span[class*="tag"], nfj-posting-requirements [class*="tag"]'
    );
    techTags.forEach((tag) => pushUnique(techStack, tag.textContent, 1, 50));

    // General requirements fallback
    if (requirements.length === 0) {
      const reqList = document.querySelectorAll(
        "section#posting-requirements li, nfj-posting-requirements li"
      );
      reqList.forEach((li) => {
        const val = utils.cleanText(li.textContent);
        if (val && val.length > 2) {
          pushUnique(requirements, val);
          pushUnique(mustHave, val);
        }
      });
    }

    // Benefits section
    const benefitItems = document.querySelectorAll(
      '[data-cy="benefits"] li, section#posting-benefits li, [commonpostingitem="benefits"] li, nfj-posting-benefits li, section[id*="benefit"] li, [data-cy="perks"] li'
    );
    if (benefitItems.length > 0) {
      matchedSelectors.push("posting-benefits");
      benefitItems.forEach((item) => pushUnique(benefits, item.textContent, 2, 250));
    }

    // 6. Job Description Container
    let descriptionHtml = null;
    let descriptionText = "";

    const descContainer = document.querySelector(
      "section#posting-description, article.posting-details, div.posting-details, main"
    );

    if (descContainer) {
      const sanitized = utils.sanitizeDomNode ? utils.sanitizeDomNode(descContainer) : descContainer.cloneNode(true);
      descriptionHtml = sanitized.innerHTML;
      descriptionText = utils.elementToStructuredText
        ? utils.elementToStructuredText(sanitized)
        : sanitized.textContent.trim();
      matchedSelectors.push("posting-description");
    }

    // Application Deadline
    const applicationDeadline = utils.extractDeadline ? utils.extractDeadline(document, ldData) : null;
    if (applicationDeadline) {
      matchedSelectors.push("deadline");
    }

    return {
      source_url: canonicalUrl,
      source_portal: "nofluffjobs",
      title: title || (document.title ? document.title.split("|")[0].trim() : "Oferta pracy"),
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
        extra_info: "Extracted via NoFluffJobs strategy",
      },
    };
  }

  return extractNoFluffJobs;
});
