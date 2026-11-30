/**
 * KandidFlow — Generic Fallback DOM Sanitizer & Extractor Strategy
 * Targets: Any job portal or careers site not covered by dedicated extractors
 */

(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.KandidFlow = root.KandidFlow || {};
    root.KandidFlow.extractors = root.KandidFlow.extractors || {};
    root.KandidFlow.extractors.fallback = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VERSION = "1.2.0";

  function extractFallback() {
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
    const ogTitle = document.querySelector('meta[property="og:title"]');
    const twitterTitle = document.querySelector('meta[name="twitter:title"]');
    const h1 = document.querySelector("h1");

    if (h1 && h1.textContent.trim()) {
      title = utils.cleanText(h1.textContent);
      matchedSelectors.push("h1");
    } else if (ldData && ldData.title) {
      title = utils.cleanText(ldData.title);
      matchedSelectors.push("ldJson.title");
    } else if (ogTitle && ogTitle.content) {
      title = utils.cleanText(ogTitle.content);
      matchedSelectors.push('meta[property="og:title"]');
    } else if (twitterTitle && twitterTitle.content) {
      title = utils.cleanText(twitterTitle.content);
      matchedSelectors.push('meta[name="twitter:title"]');
    } else {
      title = utils.cleanText(document.title);
    }

    // 2. Company Name
    let company = null;
    if (ldData && ldData.hiringOrganization) {
      const org = ldData.hiringOrganization;
      const orgName = typeof org === "string" ? org : (org && org.name ? org.name : null);
      if (orgName) {
        company = utils.cleanText(orgName);
        matchedSelectors.push("ldJson.hiringOrganization");
      }
    }
    if (!company) {
      const ogSiteName = document.querySelector('meta[property="og:site_name"]');
      if (ogSiteName && ogSiteName.content) {
        company = utils.cleanText(ogSiteName.content);
        matchedSelectors.push('meta[property="og:site_name"]');
      } else {
        // Try parsing from title: "Position at Company" or "Position | Company" or "Position - Company"
        const titleParts = document.title.split(/[-|–—•]|\bat\b|\bw\b/i);
        if (titleParts.length > 1) {
          company = utils.cleanText(titleParts[titleParts.length - 1]);
        }
      }
    }

    // 3. Locations from JSON-LD JobPosting
    let locationRaw = null;
    const locations = [];
    if (ldData && ldData.jobLocation) {
      const jobLocs = Array.isArray(ldData.jobLocation) ? ldData.jobLocation : [ldData.jobLocation];
      const rawParts = [];
      for (const loc of jobLocs) {
        if (!loc || typeof loc !== "object") continue;
        const addr = loc.address || {};
        const city = addr.addressLocality || loc.name;
        const street = addr.streetAddress && addr.streetAddress !== "." ? addr.streetAddress : null;
        const cleanCity = city && city !== "." ? (utils.cleanLocationText ? utils.cleanLocationText(city) : utils.cleanText(city)) : "";
        if (cleanCity && !locations.includes(cleanCity)) {
          locations.push(cleanCity);
        }
        if (street && cleanCity) {
          rawParts.push(`${street}, ${cleanCity}`);
        } else if (cleanCity) {
          rawParts.push(cleanCity);
        }
      }
      if (rawParts.length > 0) {
        locationRaw = rawParts.join("; ");
        matchedSelectors.push("ldJson.jobLocation");
      }
    }

    // 4. Main Content Root Selection
    const contentCandidates = [
      "main",
      "article",
      '[role="main"]',
      "#content",
      ".content",
      "#main",
      ".main",
      ".job-description",
      ".offer-description",
      "body",
    ];

    let targetRoot = null;
    for (const sel of contentCandidates) {
      const el = document.querySelector(sel);
      if (el && (el.innerText || el.textContent || "").trim().length > 150) {
        targetRoot = el;
        matchedSelectors.push(sel);
        break;
      }
    }

    if (!targetRoot) {
      targetRoot = document.body || document.documentElement;
    }

    // Sanitize DOM
    const sanitizedNode = utils.sanitizeDomNode ? utils.sanitizeDomNode(targetRoot) : targetRoot.cloneNode(true);
    let descriptionHtml = sanitizedNode.innerHTML;
    let descriptionText = utils.elementToStructuredText
      ? utils.elementToStructuredText(sanitizedNode)
      : (sanitizedNode.innerText || sanitizedNode.textContent || "").trim();

    // JSON-LD description fallback
    if ((!descriptionText || descriptionText.length < 50) && ldData && ldData.description) {
      const rawLdDesc = String(ldData.description);
      if (/<[a-z][\s\S]*>/i.test(rawLdDesc)) {
        const tempDiv = document.createElement("div");
        tempDiv.innerHTML = rawLdDesc;
        const sanitizedLd = utils.sanitizeDomNode ? utils.sanitizeDomNode(tempDiv) : tempDiv;
        descriptionHtml = sanitizedLd.innerHTML;
        descriptionText = utils.elementToStructuredText
          ? utils.elementToStructuredText(sanitizedLd)
          : utils.cleanText(sanitizedLd.textContent);
      } else {
        descriptionText = utils.cleanText(rawLdDesc);
        descriptionHtml = `<p>${descriptionText}</p>`;
      }
      matchedSelectors.push("ldJson.description");
    }

    // 5. Requirements bullets
    const requirements = [];
    const listItems = sanitizedNode.querySelectorAll("li");
    listItems.forEach((li) => {
      const txt = utils.cleanText(li.textContent);
      if (txt && txt.length > 5 && txt.length < 300 && !requirements.includes(txt)) {
        requirements.push(txt);
      }
    });

    // 6. Work Model (JSON-LD jobLocationType + text fallback)
    let workModel = null;
    if (ldData && ldData.jobLocationType) {
      const locTypeStr = Array.isArray(ldData.jobLocationType)
        ? ldData.jobLocationType.join(" ")
        : String(ldData.jobLocationType);
      if (/TELECOMMUTE/i.test(locTypeStr)) {
        workModel = "remote";
      } else if (utils.detectWorkModel) {
        workModel = utils.detectWorkModel(locTypeStr);
      }
      if (workModel) {
        matchedSelectors.push("ldJson.jobLocationType");
      }
    }
    if (!workModel && utils.detectWorkModel) {
      workModel = utils.detectWorkModel(descriptionText);
    }

    // 7. Salary (JSON-LD baseSalary + text fallback)
    let salaryParsed = { raw: null, min: null, max: null, currency: "PLN", period: "month" };
    if (ldData && ldData.baseSalary && utils.parseBaseSalary) {
      const parsedBs = utils.parseBaseSalary(ldData.baseSalary);
      if (parsedBs && (parsedBs.min != null || parsedBs.max != null || parsedBs.raw)) {
        salaryParsed = parsedBs;
        matchedSelectors.push("ldJson.baseSalary");
      }
    }
    if (!salaryParsed.raw && utils.parseSalary) {
      salaryParsed = utils.parseSalary(descriptionText.slice(0, 1500));
    }

    // 8. Contract Type & Experience Level (JSON-LD + text/title fallback)
    let contractTypeRaw = null;
    if (ldData && ldData.employmentType) {
      const empStr = Array.isArray(ldData.employmentType)
        ? ldData.employmentType.map((e) => utils.cleanText(String(e))).filter(Boolean).join(", ")
        : utils.cleanText(String(ldData.employmentType));
      if (empStr) {
        const detected = utils.detectContractType ? utils.detectContractType(empStr) : null;
        contractTypeRaw = detected || empStr;
        matchedSelectors.push("ldJson.employmentType");
      }
    }
    if (!contractTypeRaw && utils.detectContractType) {
      contractTypeRaw = utils.detectContractType(descriptionText.slice(0, 2000));
    }

    let experienceLevelRaw = null;
    if (ldData && ldData.experienceRequirements) {
      const expStr =
        typeof ldData.experienceRequirements === "string"
          ? ldData.experienceRequirements
          : JSON.stringify(ldData.experienceRequirements);
      const detected = utils.detectExperienceLevel ? utils.detectExperienceLevel(expStr) : null;
      if (detected) {
        experienceLevelRaw = detected;
        matchedSelectors.push("ldJson.experienceRequirements");
      } else if (typeof ldData.experienceRequirements === "string" && ldData.experienceRequirements.trim().length <= 80) {
        experienceLevelRaw = utils.cleanText(ldData.experienceRequirements);
        matchedSelectors.push("ldJson.experienceRequirements");
      }
    }
    if (!experienceLevelRaw && title && utils.detectExperienceLevel) {
      experienceLevelRaw = utils.detectExperienceLevel(title);
    }
    if (!experienceLevelRaw && utils.detectExperienceLevel) {
      experienceLevelRaw = utils.detectExperienceLevel(descriptionText.slice(0, 1500));
    }

    // Application Deadline
    const applicationDeadline = utils.extractDeadline ? utils.extractDeadline(document, ldData) : null;
    if (applicationDeadline) {
      matchedSelectors.push("deadline");
    }

    return {
      source_url: canonicalUrl,
      source_portal: "generic",
      title: title || "Oferta pracy",
      company: company || window.location.hostname.replace(/^www\./, ""),
      location_raw: locationRaw,
      locations: locations,
      work_model: workModel,
      work_model_details: null,
      salary_raw: salaryParsed.raw,
      salary_min: salaryParsed.min,
      salary_max: salaryParsed.max,
      salary_currency: salaryParsed.currency || "PLN",
      salary_period: salaryParsed.period || "month",
      description_html: descriptionHtml,
      description_text: descriptionText,
      requirements_raw: requirements.slice(0, 20), // Cap reasonable bullet count
      must_have_raw: [],
      nice_to_have_raw: [],
      tech_stack_raw: [],
      benefits_raw: [],
      experience_level_raw: experienceLevelRaw,
      contract_type_raw: contractTypeRaw,
      application_deadline: applicationDeadline,
      custom_metadata: {
        page_title: document.title,
        extracted_at: new Date().toISOString(),
        extractor_version: VERSION,
        raw_selectors: matchedSelectors,
        extra_info: "Extracted via Generic Fallback strategy",
      },
    };
  }

  return extractFallback;
});
