/**
 * KandidFlow — Pracuj.pl Extractor Strategy
 * Targets: *.pracuj.pl
 */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.KandidFlow = root.KandidFlow || {};
    root.KandidFlow.extractors = root.KandidFlow.extractors || {};
    root.KandidFlow.extractors.pracuj = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VERSION = "1.3.0";

  function extractPracuj() {
    const utils = (window.KandidFlow && window.KandidFlow.utils) || {};
    const matchedSelectors = [];

    // 0. Next.js SSR dehydratedState extraction
    let nextOfferData = null;
    try {
      const nextScript = document.getElementById("__NEXT_DATA__");
      if (nextScript && nextScript.textContent) {
        const parsed = JSON.parse(nextScript.textContent);
        const queries =
          (parsed.props &&
            parsed.props.pageProps &&
            parsed.props.pageProps.dehydratedState &&
            parsed.props.pageProps.dehydratedState.queries) ||
          [];
        for (const q of queries) {
          if (q && Array.isArray(q.queryKey) && q.queryKey[0] === "jobOffer") {
            nextOfferData = q.state && q.state.data;
            matchedSelectors.push('#__NEXT_DATA__[jobOffer]');
            break;
          }
        }
      }
    } catch {
      // Non-blocking
    }

    // JSON-LD fallback
    const ldData = utils.getJobPostingJsonLd ? utils.getJobPostingJsonLd(document) : null;
    if (ldData) {
      matchedSelectors.push('script[type="application/ld+json"]');
    }

    // Canonical URL
    let canonicalUrl = "";
    if (nextOfferData && nextOfferData.attributes && nextOfferData.attributes.offerAbsoluteUrl) {
      canonicalUrl = utils.canonicalizeUrl
        ? utils.canonicalizeUrl(nextOfferData.attributes.offerAbsoluteUrl)
        : nextOfferData.attributes.offerAbsoluteUrl;
    } else if (utils.getCanonicalUrl) {
      canonicalUrl = utils.getCanonicalUrl(document, window.location.href);
    } else {
      canonicalUrl = utils.canonicalizeUrl ? utils.canonicalizeUrl(window.location.href) : window.location.href;
    }

    // 1. Role Title
    let title = null;
    const titleCandidates = [
      'h1[data-test="text-positionName"]',
      '[data-test="text-positionName"]',
      'h1.offer-view__title',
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
    if (!title && nextOfferData && nextOfferData.attributes && nextOfferData.attributes.jobTitle) {
      title = utils.cleanText(nextOfferData.attributes.jobTitle);
    }
    if (!title && ldData && ldData.title) {
      title = utils.cleanText(ldData.title);
    }
    if (!title && document.title) {
      title = utils.cleanText(document.title.split("-")[0]);
    }

    // 2. Company Name
    let company = null;
    const companyCandidates = [
      'h2[data-test="text-employerName"]',
      '[data-test="anchor-employer"]',
      '[data-test="text-employerName"]',
      'h2.offer-view__employer-name',
      '[data-test="text-companyName"]',
    ];
    for (const sel of companyCandidates) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) {
        // Clone and strip child anchor tags (like 'O firmie')
        const clone = el.cloneNode(true);
        const childAnchors = clone.querySelectorAll("a, button");
        childAnchors.forEach((a) => a.remove());
        const cleanedText = utils.cleanText(clone.textContent);
        if (cleanedText) {
          company = cleanedText;
          matchedSelectors.push(sel);
          break;
        }
      }
    }
    if (!company && nextOfferData && nextOfferData.attributes && nextOfferData.attributes.displayEmployerName) {
      company = utils.cleanText(nextOfferData.attributes.displayEmployerName);
    }
    if (!company && ldData && ldData.hiringOrganization) {
      const org = ldData.hiringOrganization;
      company = utils.cleanText(typeof org === "string" ? org : org.name);
    }

    // 3. Salary
    let salaryRaw = null;
    let salaryMin = null;
    let salaryMax = null;
    let salaryCurrency = "PLN";
    let salaryPeriod = "month";

    const salaryCandidates = [
      '[data-test="text-earningAmount"]',
      'span[data-test="text-salary"]',
      '[data-test="section-salary"]',
      'div.offer-view__salary',
    ];
    for (const sel of salaryCandidates) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) {
        const text = el.textContent.trim();
        const parsed = utils.parseSalary
          ? utils.parseSalary(text)
          : { raw: text, min: null, max: null, currency: "PLN", period: "month" };
        salaryRaw = parsed.raw;
        salaryMin = parsed.min;
        salaryMax = parsed.max;
        salaryCurrency = parsed.currency;
        salaryPeriod = parsed.period || "month";
        matchedSelectors.push(sel);
        break;
      }
    }

    // Fallback to Next.js data salary
    if (!salaryRaw && nextOfferData && nextOfferData.attributes && nextOfferData.attributes.employment) {
      const contracts = nextOfferData.attributes.employment.typesOfContracts || [];
      for (const c of contracts) {
        if (c && c.salary && typeof c.salary === "object") {
          salaryMin = c.salary.from != null ? Math.round(c.salary.from) : null;
          salaryMax = c.salary.to != null ? Math.round(c.salary.to) : null;
          if (c.salary.currency && c.salary.currency.code) {
            salaryCurrency = c.salary.currency.code;
          }
          const unitHint = String(
            (c.salary.timeUnit && (c.salary.timeUnit.shortForm || c.salary.timeUnit.name)) ||
              c.salary.salaryPeriod ||
              c.salary.unit ||
              ""
          ).toLowerCase();
          if (unitHint.includes("godz") || unitHint.includes("hour") || unitHint.includes("hr") || unitHint === "h") {
            salaryPeriod = "hour";
          } else if (unitHint.includes("dzie") || unitHint.includes("day")) {
            salaryPeriod = "day";
          } else {
            salaryPeriod = "month";
          }
          const unitSuffix =
            c.salary.timeUnit && c.salary.timeUnit.shortForm ? ` / ${c.salary.timeUnit.shortForm}` : "";
          if (salaryMin && salaryMax && salaryMin !== salaryMax) {
            salaryRaw = `${salaryMin} - ${salaryMax} ${salaryCurrency}${unitSuffix}`;
          } else if (salaryMin) {
            salaryRaw = `${salaryMin} ${salaryCurrency}${unitSuffix}`;
          } else if (salaryMax) {
            salaryRaw = `${salaryMax} ${salaryCurrency}${unitSuffix}`;
          }
          break;
        }
      }
    }

    // Fallback to JSON-LD baseSalary
    if (!salaryRaw && ldData && ldData.baseSalary) {
      const parsedBs = utils.parseBaseSalary ? utils.parseBaseSalary(ldData.baseSalary) : null;
      if (parsedBs && (parsedBs.min != null || parsedBs.max != null || parsedBs.raw)) {
        salaryMin = parsedBs.min;
        salaryMax = parsedBs.max;
        salaryCurrency = parsedBs.currency || "PLN";
        salaryRaw = parsedBs.raw;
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

    // Next.js employment positionLevels & typesOfContracts
    if (nextOfferData && nextOfferData.attributes && nextOfferData.attributes.employment) {
      const emp = nextOfferData.attributes.employment;
      if (Array.isArray(emp.positionLevels) && emp.positionLevels.length > 0) {
        const levelNames = emp.positionLevels
          .map((p) => utils.cleanText((p && (p.name || p.pracujPlName)) || ""))
          .filter(Boolean);
        if (levelNames.length > 0) {
          const joined = levelNames.join(", ");
          const detected = utils.detectExperienceLevel ? utils.detectExperienceLevel(joined) : null;
          experienceLevelRaw = detected || joined;
        }
      }

      if (Array.isArray(emp.typesOfContracts) && emp.typesOfContracts.length > 0) {
        const contractNames = emp.typesOfContracts
          .map((c) => utils.cleanText((c && (c.name || c.pracujPlName)) || ""))
          .filter(Boolean);
        if (contractNames.length > 0) {
          const joined = contractNames.join(", ");
          const detected = utils.detectContractType ? utils.detectContractType(joined) : null;
          contractTypeRaw = detected || joined;
        }
      }
    }

    // Scan badges (offer-badge-title)
    const badgeElements = document.querySelectorAll('[data-test="offer-badge-title"]');
    if (badgeElements.length > 0) {
      matchedSelectors.push('[data-test="offer-badge-title"]');
      badgeElements.forEach((badge) => {
        // Clone badge to format description cleanly with comma
        const clone = badge.cloneNode(true);
        const descEl = clone.querySelector('[data-test="offer-badge-description"]');
        let descText = "";
        if (descEl) {
          descText = utils.cleanText(descEl.textContent);
          descEl.remove();
        }
        const mainBadgeText = utils.cleanText(clone.textContent);
        const fullBadgeText = descText ? `${mainBadgeText}, ${descText}` : mainBadgeText;

        const detected = utils.detectWorkModel ? utils.detectWorkModel(fullBadgeText) : null;
        if (detected) {
          if (!workModel) {
            workModel = detected;
          }
          const hasDetailsFn =
            utils.hasWorkModelDetails ||
            ((t) =>
              !/^(praca\s+)?(zdaln[a-ząćęłńóśźż]*|remote|hybryd[a-ząćęłńóśźż]*|hybrid|stacjonarn[a-ząćęłńóśźż]*|onsite|on-site)$/i.test(
                t.trim()
              ));
          const candidateDetails =
            descText && hasDetailsFn(descText)
              ? fullBadgeText
              : hasDetailsFn(fullBadgeText)
              ? fullBadgeText
              : null;

          if (candidateDetails && !workModelDetails) {
            workModelDetails = candidateDetails;
          }
        }

        if (!experienceLevelRaw && utils.detectExperienceLevel) {
          const detectedLevel = utils.detectExperienceLevel(fullBadgeText);
          if (detectedLevel) {
            experienceLevelRaw = detectedLevel;
          }
        }

        if (!contractTypeRaw && utils.detectContractType) {
          const detectedContract = utils.detectContractType(fullBadgeText);
          if (detectedContract) {
            contractTypeRaw = detectedContract;
          }
        }

        // Location badge detection (contains province description or matches location pattern)
        if (descText && !locationRaw) {
          locationRaw = mainBadgeText;
        }
      });
    }

    // DOM fallback for experience level & contract type
    if (!experienceLevelRaw) {
      const levelEls = document.querySelectorAll(
        '[data-scroll-id="position-levels"], [data-test="sections-benefit-employment-type-name"]'
      );
      for (const el of levelEls) {
        const txt = utils.cleanText(el.textContent);
        if (txt) {
          const detected = utils.detectExperienceLevel ? utils.detectExperienceLevel(txt) : null;
          experienceLevelRaw = detected || txt;
          matchedSelectors.push('[data-scroll-id="position-levels"]');
          break;
        }
      }
    }
    if (!experienceLevelRaw && title && utils.detectExperienceLevel) {
      experienceLevelRaw = utils.detectExperienceLevel(title);
    }

    if (!contractTypeRaw) {
      const contractEls = document.querySelectorAll(
        '[data-scroll-id="contract-types"], [data-test="sections-benefit-contracts"], [data-test="text-contractTypeName"]'
      );
      for (const el of contractEls) {
        const txt = utils.cleanText(el.textContent);
        if (txt) {
          const detected = utils.detectContractType ? utils.detectContractType(txt) : null;
          contractTypeRaw = detected || txt;
          matchedSelectors.push('[data-scroll-id="contract-types"]');
          break;
        }
      }
    }
    if (!contractTypeRaw && ldData && ldData.employmentType && utils.detectContractType) {
      const empStr = Array.isArray(ldData.employmentType)
        ? ldData.employmentType.join(", ")
        : String(ldData.employmentType);
      contractTypeRaw = utils.detectContractType(empStr);
    }

    // Next.js workplaces check
    if (nextOfferData && nextOfferData.attributes) {
      const workplaces = nextOfferData.attributes.workplaces || [];
      workplaces.forEach((wp) => {
        const addr = wp.displayAddress;
        if (addr && !locationRaw) {
          locationRaw = addr;
        }
        const city =
          (wp.inlandLocation && wp.inlandLocation.location && wp.inlandLocation.location.name) ||
          (addr ? addr.split(",").pop().trim() : null);
        if (city && !locations.includes(city)) {
          locations.push(city);
        }
      });

      // Next.js work modes check
      if (!workModel && nextOfferData.attributes.employment) {
        const modes = nextOfferData.attributes.employment.workModes || [];
        for (const m of modes) {
          const modeText = m.name || m.code || "";
          const detected = utils.detectWorkModel ? utils.detectWorkModel(modeText) : null;
          if (detected) {
            workModel = detected;
            const hasDetailsFn =
              utils.hasWorkModelDetails ||
              ((t) =>
                !/^(praca\s+)?(zdaln[a-ząćęłńóśźż]*|remote|hybryd[a-ząćęłńóśźż]*|hybrid|stacjonarn[a-ząćęłńóśźż]*|onsite|on-site)$/i.test(
                  t.trim()
                ));
            if (hasDetailsFn(modeText) && !workModelDetails) {
              workModelDetails = modeText;
            }
            break;
          }
        }
      }
    }

    // JSON-LD fallback for location
    if (!locationRaw && ldData && ldData.jobLocation) {
      const locObj = Array.isArray(ldData.jobLocation) ? ldData.jobLocation[0] : ldData.jobLocation;
      const locName = locObj && (locObj.name || (locObj.address && locObj.address.addressLocality));
      if (locName) {
        locationRaw = locName;
        if (!locations.includes(locName)) locations.push(locName);
      }
    }

    if (locationRaw) {
      if (locations.length === 0) {
        const parts = locationRaw
          .split(/[,;/+]+/)
          .map((s) => (utils.cleanLocationText ? utils.cleanLocationText(s) : s.trim()))
          .filter((s) => s.length > 1 && !/^\d+/.test(s));
        for (const p of parts) {
          if (!locations.includes(p)) locations.push(p);
        }
      }
      if (!workModel && utils.detectWorkModel) {
        workModel = utils.detectWorkModel(locationRaw);
      }
    }

    // 5. Requirements (must_have_raw, nice_to_have_raw, requirements_raw), Tech Stack & Benefits
    const mustHave = [];
    const niceToHave = [];
    const requirements = [];
    const techStack = [];
    const benefits = [];

    const pushUnique = (arr, val, minLen = 2, maxLen = 350) => {
      if (!val) return;
      const clean = utils.cleanText(val);
      if (clean && clean.length >= minLen && clean.length <= maxLen && !arr.includes(clean)) {
        arr.push(clean);
      }
    };

    // 5.1 Must-have requirements
    const mustSelectors = [
      'section[data-test="section-requirements-expected"]',
      '[data-test="section-requirements-expected"]',
      '[data-scroll-id^="requirements-expected"]',
    ];
    for (const sel of mustSelectors) {
      const secs = document.querySelectorAll(sel);
      if (secs.length > 0) {
        matchedSelectors.push(sel);
        secs.forEach((sec) => {
          sec.querySelectorAll('[data-test="text-bullet"], li').forEach((b) => {
            pushUnique(mustHave, b.textContent);
          });
        });
      }
    }

    // 5.2 Nice-to-have requirements
    const niceSelectors = [
      'section[data-test="section-requirements-optional"]',
      '[data-test="section-requirements-optional"]',
      '[data-scroll-id^="requirements-optional"]',
    ];
    for (const sel of niceSelectors) {
      const secs = document.querySelectorAll(sel);
      if (secs.length > 0) {
        matchedSelectors.push(sel);
        secs.forEach((sec) => {
          sec.querySelectorAll('[data-test="text-bullet"], li').forEach((b) => {
            pushUnique(niceToHave, b.textContent);
          });
        });
      }
    }

    // Fallback to Next.js textSections for requirements
    if (nextOfferData && Array.isArray(nextOfferData.textSections)) {
      for (const sec of nextOfferData.textSections) {
        if (!sec || !Array.isArray(sec.textElements)) continue;
        if (sec.sectionType === "requirements-expected" && mustHave.length === 0) {
          sec.textElements.forEach((t) => pushUnique(mustHave, t));
        } else if (sec.sectionType === "requirements-optional" && niceToHave.length === 0) {
          sec.textElements.forEach((t) => pushUnique(niceToHave, t));
        }
      }
    }

    // Fallback: general section[data-test="section-requirements"] (excluding optional sub-section)
    if (mustHave.length === 0) {
      const reqSecs = document.querySelectorAll('section[data-test="section-requirements"]');
      if (reqSecs.length > 0) {
        matchedSelectors.push('section[data-test="section-requirements"]');
        reqSecs.forEach((sec) => {
          sec.querySelectorAll('[data-test="text-bullet"], li').forEach((b) => {
            if (b.closest('[data-scroll-id^="requirements-optional"], [data-test*="requirements-optional"]')) {
              return;
            }
            pushUnique(mustHave, b.textContent);
          });
        });
      }
    }

    for (const item of mustHave) pushUnique(requirements, item);
    for (const item of niceToHave) pushUnique(requirements, item);

    // 5.3 Dedicated Tech Stack (NOT dumped into requirements_raw)
    const techItems = document.querySelectorAll(
      '[data-test="item-technologies-expected"], [data-test="item-technologies-optional"], [data-test="item-technologies-os"], [data-test="section-technologies"] li, [data-test="it-technologies"] div, [data-test="it-technologies"] span'
    );
    if (techItems.length > 0) {
      matchedSelectors.push('[data-test="section-technologies"]');
      techItems.forEach((item) => {
        pushUnique(techStack, item.textContent, 1, 60);
      });
    }

    if (nextOfferData && Array.isArray(nextOfferData.textSections)) {
      for (const sec of nextOfferData.textSections) {
        if (
          sec &&
          (sec.sectionType === "technologies-expected" ||
            sec.sectionType === "technologies-optional" ||
            sec.sectionType === "technologies-os") &&
          Array.isArray(sec.textElements)
        ) {
          sec.textElements.forEach((t) => pushUnique(techStack, t, 1, 60));
        }
      }
    }

    if (nextOfferData && Array.isArray(nextOfferData.secondaryAttributes)) {
      for (const attr of nextOfferData.secondaryAttributes) {
        const code = String((attr && attr.code) || "").toLowerCase();
        if (!code.includes("technolog")) continue;
        if (attr && attr.model && Array.isArray(attr.model.items)) {
          for (const item of attr.model.items) {
            if (item && item.name) {
              pushUnique(techStack, item.name, 1, 60);
            }
          }
        }
      }
    }

    // 5.4 Dedicated Benefits (without polluting description_text)
    const benefitEls = document.querySelectorAll(
      'section[data-test="section-benefits"] [data-test="text-benefit-title"], section[data-test="section-benefits"] li'
    );
    if (benefitEls.length > 0) {
      matchedSelectors.push('section[data-test="section-benefits"]');
      benefitEls.forEach((el) => {
        const titleNode = el.querySelector ? el.querySelector('[data-test="text-benefit-title"]') : null;
        const txt = titleNode ? titleNode.textContent : el.textContent;
        pushUnique(benefits, txt, 2, 250);
      });
    }

    if (benefits.length === 0 && nextOfferData && Array.isArray(nextOfferData.textSections)) {
      for (const sec of nextOfferData.textSections) {
        if (sec && sec.sectionType === "benefits" && Array.isArray(sec.textElements)) {
          sec.textElements.forEach((t) => pushUnique(benefits, t, 2, 250));
        }
      }
    }

    // 6. Job Description Container
    // In modern Pracuj.pl, offer sections are individual <section data-test="section-...">
    let descriptionHtml = null;
    let descriptionText = "";

    const offerSections = document.querySelectorAll(
      'section[data-test^="section-"], div[data-test="work-conditions"]'
    );

    if (offerSections.length > 0) {
      matchedSelectors.push('section[data-test^="section-"]');
      const descParts = [];
      const htmlParts = [];

      offerSections.forEach((sec) => {
        const testAttr = sec.getAttribute("data-test") || "";
        // Exclude pure advertising, corporate media, benefits or share banners
        if (
          testAttr === "section-benefits" ||
          testAttr === "section-media" ||
          testAttr === "section-sharing" ||
          testAttr === "section-recommendations" ||
          testAttr === "section-about-us"
        ) {
          return;
        }

        const titleEl = sec.querySelector('[data-test="text-offer-section-title"], h2, h3');
        const secTitle = titleEl ? utils.cleanText(titleEl.textContent) : "";

        const cloned = utils.sanitizeDomNode ? utils.sanitizeDomNode(sec) : sec.cloneNode(true);
        htmlParts.push(cloned.outerHTML);

        // Format into readable structured text
        const bullets = cloned.querySelectorAll("li");
        if (bullets.length > 0) {
          const bulletLines = [];
          bullets.forEach((b) => {
            const bText = utils.cleanText(b.textContent);
            if (bText) bulletLines.push(`• ${bText}`);
          });
          if (secTitle) {
            descParts.push(`\n### ${secTitle}\n` + bulletLines.join("\n"));
          } else {
            descParts.push(bulletLines.join("\n"));
          }
        } else {
          const pEls = cloned.querySelectorAll("p");
          if (pEls.length > 0) {
            const pLines = [];
            pEls.forEach((p) => {
              const pText = utils.cleanText(p.textContent);
              if (pText) pLines.push(pText);
            });
            if (secTitle) {
              descParts.push(`\n### ${secTitle}\n` + pLines.join("\n\n"));
            } else {
              descParts.push(pLines.join("\n\n"));
            }
          } else {
            const sText = utils.cleanText(cloned.textContent);
            if (sText && sText.length > 20) {
              if (secTitle && !sText.startsWith(secTitle)) {
                descParts.push(`\n### ${secTitle}\n` + sText);
              } else {
                descParts.push(sText);
              }
            }
          }
        }
      });

      if (descParts.length > 0) {
        descriptionText = utils.cleanText(descParts.join("\n\n"));
        descriptionHtml = `<div>${htmlParts.join("\n")}</div>`;
      }
    }

    // Fallback if no sections matched
    if (!descriptionText) {
      const contentContainer = document.querySelector('[data-test="section-offer-content"], main, article');
      if (contentContainer) {
        const cloned = contentContainer.cloneNode(true);
        const sectionsToRemove = cloned.querySelectorAll(
          'section[data-test="section-benefits"], section[data-test="section-about-us"], section[data-test="section-recommendations"], footer, nav, [data-test="section-sharing"]'
        );
        sectionsToRemove.forEach((el) => el.remove());

        const sanitized = utils.sanitizeDomNode ? utils.sanitizeDomNode(cloned) : cloned;
        descriptionHtml = sanitized.innerHTML;
        descriptionText = utils.elementToStructuredText
          ? utils.elementToStructuredText(sanitized)
          : sanitized.textContent.trim();
      } else {
        descriptionText = document.body ? document.body.innerText.slice(0, 4000) : "";
      }
    }

    // Application Deadline
    const applicationDeadline = utils.extractDeadline ? utils.extractDeadline(document, ldData, nextOfferData) : null;
    if (applicationDeadline) {
      matchedSelectors.push("deadline");
    }

    return {
      source_url: canonicalUrl,
      source_portal: "pracuj",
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
        extra_info: "Extracted via Pracuj.pl strategy",
      },
    };
  }

  return extractPracuj;
});
