/**
 * KandidFlow — LinkedIn Extractor Strategy
 * Targets: *.linkedin.com
 */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.KandidFlow = root.KandidFlow || {};
    root.KandidFlow.extractors = root.KandidFlow.extractors || {};
    root.KandidFlow.extractors.linkedin = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VERSION = "1.2.0";

  function extractLinkedIn() {
    const utils = (window.KandidFlow && window.KandidFlow.utils) || {};
    let canonicalUrl = utils.canonicalizeUrl
      ? utils.canonicalizeUrl(window.location.href)
      : window.location.href;

    // Handle /jobs/search/ SPA view where URL might lack currentJobId or differ from active job card link
    if (!/\/jobs\/view\/\d+\/?$/.test(canonicalUrl)) {
      const jobLinkEl = document.querySelector(
        'div.job-details-jobs-unified-top-card__job-title a[href*="/jobs/view/"], h1 a[href*="/jobs/view/"], a.job-details-jobs-unified-top-card__job-title-link[href*="/jobs/view/"]'
      );
      if (jobLinkEl) {
        const href = jobLinkEl.getAttribute("href") || "";
        const absUrl = href.startsWith("http") ? href : `https://www.linkedin.com${href}`;
        canonicalUrl = utils.canonicalizeUrl ? utils.canonicalizeUrl(absUrl) : absUrl;
      }
    }

    const matchedSelectors = [];
    const ldData = utils.getJobPostingJsonLd ? utils.getJobPostingJsonLd(document) : null;
    if (ldData) {
      matchedSelectors.push('script[type="application/ld+json"]');
    }

    // 1. Role Title
    let title = null;
    const titleCandidates = [
      "h1.job-details-jobs-unified-top-card__job-title",
      "h1.top-card-layout__title",
      "h1.topcard__title",
      "div.job-details-jobs-unified-top-card__title-container h1",
      "h2.job-details-jobs-unified-top-card__job-title",
      "h1",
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
      "a.job-details-jobs-unified-top-card__primary-description-container-anchor",
      "div.job-details-jobs-unified-top-card__company-name a",
      "div.job-details-jobs-unified-top-card__company-name",
      "span.job-details-jobs-unified-top-card__company-name",
      "a.topcard__org-name-link",
      "span.topcard__flavor",
      'a[href*="/company/"]',
    ];
    for (const sel of companyCandidates) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) {
        company = utils.cleanText(el.textContent);
        matchedSelectors.push(sel);
        break;
      }
    }

    // 3. Work Model, Locations, Experience Level & Contract Type
    let workModel = null;
    let workModelDetails = null;
    const locations = [];
    let locationRaw = null;
    let experienceLevelRaw = null;
    let contractTypeRaw = null;
    const techStack = [];

    const pushTech = (val) => {
      if (!val) return;
      const clean = utils.cleanText(val);
      if (clean && clean.length >= 1 && clean.length <= 60 && !techStack.includes(clean)) {
        techStack.push(clean);
      }
    };

    const PAREN_WORK_MODEL_RE =
      /\s*\(([^)]*(?:remote|hybrid|on-?site|in-?office|zdaln|hybryd|stacjonarn|biur)[^)]*)\)\s*$/i;

    // Workplace type, Location & Insight badges
    const metaBadges = document.querySelectorAll(
      [
        "span.job-details-jobs-unified-top-card__bullet",
        "div.job-details-jobs-unified-top-card__workplace-type",
        "span.topcard__flavor--bullet",
        "li.job-details-jobs-unified-top-card__job-insight span",
        "div.job-details-jobs-unified-top-card__primary-description-container span.tvm__text",
        "div.job-details-preferences-and-skills__pill span",
      ].join(", ")
    );

    metaBadges.forEach((b) => {
      const txt = utils.cleanText(b.textContent);
      if (!txt) return;

      // Handle parenthetical work model inside location strings like "Warsaw, Masovian, Poland (Hybrid)"
      const parenMatch = txt.match(PAREN_WORK_MODEL_RE);
      if (parenMatch) {
        const strippedLoc = txt.replace(PAREN_WORK_MODEL_RE, "").trim();
        const parenWorkModel = utils.detectWorkModel ? utils.detectWorkModel(parenMatch[1]) : null;
        if (parenWorkModel && !workModel) {
          workModel = parenWorkModel;
        }
        if (strippedLoc && !locationRaw) {
          locationRaw = strippedLoc;
        }
      }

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
        if (hasDetails && !parenMatch && !workModelDetails) {
          workModelDetails = txt;
        }
      } else if (
        !locationRaw &&
        !/applicant|aplikuj|ago|temu|reposted|odnowiono|skills?:|umiejętności:/i.test(txt)
      ) {
        if (/poland|polska|warsaw|warszawa|krakow|kraków|wroclaw|wrocław|gdansk|gdańsk|poznan|poznań|europe|united states/i.test(txt) || txt.includes(",")) {
          locationRaw = txt;
        }
      }

      if (!experienceLevelRaw && utils.detectExperienceLevel) {
        const expDetected = utils.detectExperienceLevel(txt);
        if (expDetected) {
          experienceLevelRaw = expDetected;
        }
      }

      if (!contractTypeRaw && utils.detectContractType) {
        const contractDetected = utils.detectContractType(txt);
        if (contractDetected) {
          contractTypeRaw = contractDetected;
        }
      }

      // Check inline "Skills: X, Y, Z" insight
      if (/^(?:skills|umiejętności)\s*:/i.test(txt)) {
        const rawSkills = txt.replace(/^(?:skills|umiejętności)\s*:/i, "");
        rawSkills.split(/[,·•]+/).forEach((s) => pushTech(s));
      }
    });

    // Public LinkedIn job view criteria items (Seniority level, Employment type)
    const criteriaItems = document.querySelectorAll("li.description__job-criteria-item");
    criteriaItems.forEach((item) => {
      const headerEl = item.querySelector("h3");
      const valEl = item.querySelector("span.description__job-criteria-text, span");
      const header = headerEl ? utils.cleanText(headerEl.textContent).toLowerCase() : "";
      const val = valEl ? utils.cleanText(valEl.textContent) : "";
      if (!val) return;
      if (header.includes("seniority") || header.includes("poziom")) {
        if (!experienceLevelRaw) {
          experienceLevelRaw = (utils.detectExperienceLevel && utils.detectExperienceLevel(val)) || val;
          matchedSelectors.push("li.description__job-criteria-item");
        }
      } else if (header.includes("employment") || header.includes("zatrudnienia") || header.includes("rodzaj")) {
        if (!contractTypeRaw) {
          const detected = utils.detectContractType ? utils.detectContractType(val) : null;
          contractTypeRaw = detected || (/\bcontract\b/i.test(val) ? "B2B" : null);
        }
      }
    });

    if (!experienceLevelRaw && title && utils.detectExperienceLevel) {
      experienceLevelRaw = utils.detectExperienceLevel(title);
    }

    if (!contractTypeRaw && ldData && ldData.employmentType && utils.detectContractType) {
      const empStr = Array.isArray(ldData.employmentType)
        ? ldData.employmentType.join(", ")
        : String(ldData.employmentType);
      contractTypeRaw = utils.detectContractType(empStr);
    }

    if (locationRaw) {
      const parts = locationRaw.split(/[,;/+]+/).map((s) => s.trim()).filter(Boolean);
      locations.push(...parts);
    }

    // Skills pills / dedicated skills sections
    const skillElements = document.querySelectorAll(
      [
        "a.job-details-how-you-match__skills-item-link",
        "div.job-details-how-you-match__skills-section a",
        "div.job-details-preferences-and-skills__pill span",
        '[class*="skills-section"] li',
        '[data-test-id*="skill"]',
      ].join(", ")
    );
    if (skillElements.length > 0) {
      matchedSelectors.push("linkedin-skills");
      skillElements.forEach((el) => {
        const txt = utils.cleanText(el.textContent);
        if (txt && !/^\d+\s+of\s+\d+|skills?|show\s+more|pokaż/i.test(txt)) {
          pushTech(txt);
        }
      });
    }

    // 4. Salary
    let salaryRaw = null;
    let salaryMin = null;
    let salaryMax = null;
    let salaryCurrency = "PLN";
    let salaryPeriod = "month";

    const salaryContainer = document.querySelector(
      'div.job-details-jobs-unified-top-card__job-insight span[class*="salary"], div.job-details-preferences-and-skills span'
    );
    if (salaryContainer && salaryContainer.textContent.trim()) {
      const text = salaryContainer.textContent.trim();
      const parsed = utils.parseSalary
        ? utils.parseSalary(text)
        : { raw: text, min: null, max: null, currency: "PLN", period: "month" };
      salaryRaw = parsed.raw;
      salaryMin = parsed.min;
      salaryMax = parsed.max;
      salaryCurrency = parsed.currency;
      salaryPeriod = parsed.period || "month";
      matchedSelectors.push("linkedin-salary");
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

    // 5. Job Description Container
    let descriptionHtml = null;
    let descriptionText = "";
    const descCandidates = [
      "#job-details",
      "div.jobs-description__content",
      "div.show-more-less-html__markup",
      "div.description__text",
      "article.jobs-description",
    ];

    let descElement = null;
    for (const sel of descCandidates) {
      const el = document.querySelector(sel);
      if (el && el.innerHTML.trim().length > 80) {
        descElement = el;
        matchedSelectors.push(sel);
        break;
      }
    }

    const requirements = [];
    if (descElement) {
      const cloned = descElement.cloneNode(true);

      // Strip LinkedIn noise: feedback buttons, premium badges, translate widgets
      const noise = cloned.querySelectorAll(
        'button, [class*="feedback"], [class*="applicant"], [class*="similar"], [class*="footer"], [class*="share"], [class*="banner"]'
      );
      noise.forEach((n) => n.remove());

      const sanitized = utils.sanitizeDomNode ? utils.sanitizeDomNode(cloned) : cloned;
      descriptionHtml = sanitized.innerHTML;
      descriptionText = utils.elementToStructuredText
        ? utils.elementToStructuredText(sanitized)
        : sanitized.textContent.trim();

      // Extract requirement bullets from description
      const bullets = sanitized.querySelectorAll("li");
      bullets.forEach((li) => {
        const txt = utils.cleanText(li.textContent);
        if (txt && txt.length > 5 && txt.length < 350) {
          requirements.push(txt);
        }
      });
    }

    // Application Deadline
    const applicationDeadline = utils.extractDeadline ? utils.extractDeadline(document, ldData) : null;
    if (applicationDeadline) {
      matchedSelectors.push("deadline");
    }

    return {
      source_url: canonicalUrl,
      source_portal: "linkedin",
      title: title || document.title.replace(/\|.*LinkedIn/i, "").trim(),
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
      requirements_raw: requirements,
      tech_stack_raw: techStack,
      experience_level_raw: experienceLevelRaw,
      contract_type_raw: contractTypeRaw,
      application_deadline: applicationDeadline,
      custom_metadata: {
        page_title: document.title,
        extracted_at: new Date().toISOString(),
        extractor_version: VERSION,
        raw_selectors: matchedSelectors,
        extra_info: "Extracted via LinkedIn strategy",
      },
    };
  }

  return extractLinkedIn;
});
