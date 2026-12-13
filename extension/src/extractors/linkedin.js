/**
 * KandidFlow — LinkedIn Extractor Strategy
 * Targets: *.linkedin.com
 * Supports:
 *  - 2025/2026 SDUI authenticated views (full-screen /jobs/view/<id> & split-view /jobs/collections, /jobs/search-results)
 *  - Legacy authenticated Ember views (.job-details-jobs-unified-top-card__*, #job-details)
 *  - Public Guest SSR views (.top-card-layout, .two-pane-serp-page__detail-view, JSON-LD)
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

  const VERSION = "2.0.1";

  const ACTION_OR_NOISE_TEXT_RE =
    /^(?:aplikuj|apply|łatwe\s+aplikowanie|easy\s+apply|zapisz|zapisano|save|saved|więcej\s+opcji|more\s+options|udostępnij|share|zweryfikowana\s+oferta\s+pracy|verified\s+job|pokaż\s+wszystko|show\s+all|odrzuć|dismiss)$/i;

  const PREMIUM_NOISE_RE =
    /premium|aktywuj\s+premium|wypróbuj\s+1\s+miesiąc|zobacz,\s*jak\s+wypadasz|opublikuj\s+ofertę/i;

  const METADATA_HINT_RE =
    /temu|ago|kandydat|osób|applicant|kliknę|clicked|reposted|odnowiono/i;

  const PROMOTED_HINT_RE =
    /promowane\s+przez|promoted\s+by|odpowiedzi\s+są\s+zarządzane|responses\s+managed/i;

  const PAREN_WORK_MODEL_RE =
    /\s*\(([^)]*(?:remote|hybrid|on-?site|in-?office|zdaln|hybryd|stacjonarn|biur)[^)]*)\)\s*$/i;

  const ADMIN_REGION_RE =
    /^(?:woj\.\s+.+|.+voivodeship|masovian|mazowieckie|lesser\s+poland|małopolskie|greater\s+poland|wielkopolskie|silesian|śląskie|lower\s+silesian|dolnośląskie|pomeranian|pomorskie|lubelskie|łódzkie|lodzkie|podlaskie|podkarpackie|kujawsko-pomorskie|zachodniopomorskie|warmińsko-mazurskie|świętokrzyskie|lubuskie|opolskie|kuyavian-pomeranian|west\s+pomeranian|warmian-masurian|holy\s+cross|podlasie|subcarpathian|lubusz|opole)$/i;

  const COUNTRY_PART_RE = /^(?:polska|poland)$/i;

  const DESC_HEADING_RE = /^(?:informacje\s+o\s+ofercie\s+pracy|about\s+the\s+job)$/i;

  const MUST_HEADING_RE =
    /^(?:wymagania(?:\s+obowiązkowe|\s+niezbędne)?|nasze\s+wymagania|oczekujemy|czego\s+oczekujemy|kogo\s+szukamy|kogo\s+poszukujemy|profil\s+kandydata|aplikuj,?\s*jeśli|requirements|our\s+requirements|must\s+have|must-have|required(?:\s+skills)?|what\s+we\s+expect|who\s+you\s+are|qualifications|your\s+profile|mandatory(?:\s+skills)?|basic\s+qualifications)$/i;

  const NICE_HEADING_RE =
    /^(?:mile\s+widziane|dodatkowo\s+docenimy|dodatkowe\s+atuty|dodatkowe\s+wymagania|dodatkowym\s+atutem|atutem\s+będzie|będzie\s+atutem|nice\s+to\s+have|nice-to-have|bonus(?:\s+points)?|plus|optional|preferred(?:\s+skills)?|preferred\s+qualifications|additional(?:\s+skills|\s+assets)?|good\s+to\s+have)$/i;

  const BENEFITS_HEADING_RE =
    /^(?:oferujemy|co\s+oferujemy|to\s+oferujemy|benefity|nasze\s+benefity|dlaczego\s+warto|zapewniamy|to\s+masz\s+na\s+bank|na\s+bank\s+zadbamy\s+dla\s+ciebie\s+o|we\s+offer|what\s+we\s+offer|our\s+offer|benefits|perks|perks\s+and\s+benefits|benefits\s+and\s+perks|why\s+join\s+us|advantages\s+of\s+contracting\s+with\s+us)$/i;

  const RESPONSIBILITIES_HEADING_RE =
    /^(?:obowiązki|zakres\s+obowiązków|twój\s+zakres\s+obowiązków|twoje\s+zadania(?:\s+w\s+tej\s+roli)?|zadania|responsibilities|key\s+responsibilities|your\s+role|what\s+you(?:'ll|\s+will)\s+do|about\s+the\s+role|about\s+this\s+role)$/i;

  const STOP_HEADING_RE =
    /^(?:o\s+firmie|o\s+nas|kim\s+jesteśmy|about\s+us|about\s+the\s+company|note|uwaga|jak\s+wygląda\s+wdrożenie.*|dołącz\s+do\s+nas.*|rodo|gdpr|klauzula.*)$/i;

  function cleanTextSafe(utils, text) {
    if (!text || typeof text !== "string") return "";
    if (utils && typeof utils.cleanText === "function") {
      return utils.cleanText(text);
    }
    return text.replace(/[\u00a0\u202f\u2009]/g, " ").replace(/\s+/g, " ").trim();
  }

  function isInsideLeftJobList(node) {
    if (!node || !node.closest) return false;
    return Boolean(
      node.closest(
        '[componentkey="SearchResultsMainContent"], [componentkey^="job-card-component-ref-"], .jobs-search-results-list, .two-pane-serp-page__results-list'
      )
    );
  }

  function containsJobList(node) {
    if (!node || !node.querySelectorAll) return false;
    if (node.querySelector('[componentkey="SearchResultsMainContent"], .jobs-search-results-list')) {
      return true;
    }
    return node.querySelectorAll('[componentkey^="job-card-component-ref-"]').length >= 2;
  }

  function isInsideNoiseSlot(node) {
    if (!node || !node.closest) return false;
    return Boolean(
      node.closest(
        '[id^="JobDetailsPeopleWhoCanHelpSlot_"], [id^="JobDetailsSimilarJobsSlot_"], [id^="JobDetails_AboutTheCompany_"], [id^="JobDetails_Premium"], [id^="JobDetails_ManageJobBanner_"], [id^="JobDetails_CourseRecommendations_"], [id^="JobDetails_ResumeReview_"], [id^="JobDetails_JobAlertToggle_"]'
      )
    );
  }

  function findDescHeadingElement(root) {
    if (!root || !root.querySelectorAll) return null;
    const headings = root.querySelectorAll("h2, h3");
    for (const h of headings) {
      const txt = cleanTextSafe(null, h.textContent);
      if (DESC_HEADING_RE.test(txt)) {
        return h;
      }
    }
    return null;
  }

  /**
   * Resolves the active job detail container (`detailRoot`) and its Top Card (`topCard`),
   * isolating the active posting from both the left-hand job list (split-view) and
   * right-hand Premium/ad sidebars (full-screen).
   */
  function resolveDetailScope(utils) {
    const isSplitView =
      Boolean(
        document.querySelector(
          '[componentkey="SearchResultsMainContent"], [componentkey^="job-card-component-ref-"], .jobs-search-results-list, .two-pane-serp-page__results-list'
        )
      ) || /\/jobs\/(?:search|collections)/i.test(window.location.pathname || "");

    // 1. Primary: 2025/2026 SDUI screen container
    const screenRoot = document.querySelector('[data-sdui-screen*="JobDetails"]');
    if (screenRoot) {
      const lazyCols = Array.from(screenRoot.querySelectorAll('[data-testid="lazy-column"]'));
      let detailRoot = lazyCols.find(
        (col) =>
          !containsJobList(col) &&
          (col.querySelector('[data-testid="expandable-text-box"]') ||
            col.querySelector('[id^="JobDetails_AboutTheCompany_"]') ||
            findDescHeadingElement(col))
      );

      if (!detailRoot && !containsJobList(screenRoot)) {
        detailRoot = screenRoot;
      }

      if (detailRoot) {
        let topCard = null;
        const children = Array.from(detailRoot.children || []);
        for (const child of children) {
          if (
            child.querySelector('[data-testid="expandable-text-box"]') ||
            child.querySelector('[id^="JobDetails_AboutTheCompany_"]') ||
            child.querySelector('[id^="JobDetailsPeopleWhoCanHelpSlot_"]') ||
            child.querySelector('[id^="JobDetails_ManageJobBanner_"]')
          ) {
            continue;
          }
          if (child.querySelector('a[href*="/company/"], a[href*="/school/"]')) {
            topCard = child;
            break;
          }
        }
        return { mode: "sdui", isSplitView, detailRoot, topCard };
      }
    }

    // 2. Legacy Authenticated Ember layout
    const emberSelectors = [
      ".jobs-search__job-details--wrapper",
      ".jobs-details__main-content",
      ".scaffold-layout__detail",
      "div.job-view-layout",
    ];
    for (const sel of emberSelectors) {
      const el = document.querySelector(sel);
      if (el && !containsJobList(el)) {
        const topCard =
          el.querySelector(".job-details-jobs-unified-top-card__container--two-pane, .jobs-unified-top-card, .job-details-jobs-unified-top-card") ||
          el;
        return { mode: "ember", isSplitView, detailRoot: el, topCard };
      }
    }

    // 3. Public Guest SSR layout
    const publicDetail = document.querySelector(".two-pane-serp-page__detail-view");
    if (publicDetail) {
      const topCard = publicDetail.querySelector(".top-card-layout") || publicDetail;
      return { mode: "public", isSplitView, detailRoot: publicDetail, topCard };
    }
    const publicTopCard = document.querySelector(".top-card-layout");
    if (publicTopCard) {
      const detailRoot =
        publicTopCard.closest("main") || publicTopCard.parentElement || document.body;
      return { mode: "public", isSplitView, detailRoot, topCard: publicTopCard };
    }

    // 4. Structural Anchor Fallback (if data-sdui-screen attribute changes)
    const anchor =
      document.querySelector('[data-testid="expandable-text-box"]') ||
      findDescHeadingElement(document) ||
      document.querySelector("#job-details, div.jobs-description__content, div.description__text");
    if (anchor && !isInsideLeftJobList(anchor)) {
      let cur = anchor.parentElement;
      let candidate = null;
      while (cur && cur !== document.body) {
        if (containsJobList(cur)) {
          break;
        }
        if (cur.querySelector('a[href*="/company/"], a[href*="/school/"]') || cur.querySelector("h1")) {
          candidate = cur;
        }
        cur = cur.parentElement;
      }
      if (candidate) {
        return { mode: "structural", isSplitView, detailRoot: candidate, topCard: candidate };
      }
    }

    return { mode: "none", isSplitView, detailRoot: null, topCard: null };
  }

  function extractJobIdFromAttr(val) {
    if (!val || typeof val !== "string") return null;
    const m = val.match(/(?:_|-)(\d{6,})$/);
    return m ? m[1] : null;
  }

  function resolveCanonicalUrl(utils, detailRoot, topCard) {
    const rawHref = window.location.href || "";
    const fromWindow =
      utils && typeof utils.canonicalizeUrl === "function"
        ? utils.canonicalizeUrl(rawHref)
        : rawHref;

    if (/\/jobs\/view\/\d+$/.test(fromWindow)) {
      return fromWindow;
    }

    // Check links inside topCard and detailRoot
    const searchRoots = [topCard, detailRoot].filter(Boolean);
    for (const root of searchRoots) {
      const jobLinks = root.querySelectorAll('a[href*="/jobs/view/"]');
      for (const link of jobLinks) {
        if (isInsideNoiseSlot(link) || isInsideLeftJobList(link)) continue;
        const href = link.getAttribute("href") || "";
        const absUrl = href.startsWith("http") ? href : `https://www.linkedin.com${href}`;
        const canon =
          utils && typeof utils.canonicalizeUrl === "function"
            ? utils.canonicalizeUrl(absUrl)
            : absUrl;
        if (/\/jobs\/view\/\d+$/.test(canon)) {
          return canon;
        }
      }
    }

    // Check SDUI componentkey / id job ID suffixes inside detailRoot
    if (detailRoot && detailRoot.querySelectorAll) {
      const tagged = detailRoot.querySelectorAll(
        '[id^="JobDetails_"], [componentkey^="JobDetails"], [componentkey^="auto-binding-"]'
      );
      for (const el of tagged) {
        const idMatch =
          extractJobIdFromAttr(el.getAttribute("id")) ||
          extractJobIdFromAttr(el.getAttribute("componentkey"));
        if (idMatch) {
          return `https://www.linkedin.com/jobs/view/${idMatch}`;
        }
      }
    }

    // Check active card in split-view left list
    const activeCardLink = document.querySelector(
      '[aria-current="page"][href*="currentJobId="], [aria-current="page"] a[href*="currentJobId="], .jobs-search-results-list__list-item--active a[href*="/jobs/view/"]'
    );
    if (activeCardLink) {
      const href = activeCardLink.getAttribute("href") || "";
      const absUrl = href.startsWith("http") ? href : `https://www.linkedin.com${href}`;
      const canon =
        utils && typeof utils.canonicalizeUrl === "function"
          ? utils.canonicalizeUrl(absUrl)
          : absUrl;
      if (/\/jobs\/view\/\d+$/.test(canon)) {
        return canon;
      }
    }

    const activeDataJob = document.querySelector("[data-occludable-job-id].jobs-search-results-list__list-item--active");
    if (activeDataJob) {
      const jid = activeDataJob.getAttribute("data-occludable-job-id");
      if (jid && /^\d+$/.test(jid)) {
        return `https://www.linkedin.com/jobs/view/${jid}`;
      }
    }

    return fromWindow;
  }

  function findDescriptionElement(detailRoot) {
    const scope = detailRoot || document;
    const candidates = [
      '[data-testid="expandable-text-box"]',
      "#job-details",
      "div.jobs-description__content",
      "div.show-more-less-html__markup",
      "div.description__text",
      "article.jobs-description",
    ];
    for (const sel of candidates) {
      const nodes = scope.querySelectorAll(sel);
      for (const el of nodes) {
        if (isInsideNoiseSlot(el) || isInsideLeftJobList(el)) continue;
        if (el.innerHTML && el.innerHTML.trim().length > 40) {
          return el;
        }
      }
    }

    // Fallback: container holding <h2>Informacje o ofercie pracy</h2> or <h2>About the job</h2>
    const heading = findDescHeadingElement(scope);
    if (heading && heading.parentElement && heading.parentElement.parentElement) {
      const card = heading.parentElement.parentElement;
      if (!isInsideNoiseSlot(card) && card.textContent && card.textContent.trim().length > 80) {
        return card;
      }
    }

    return null;
  }

  /**
   * Expands collapsed job description ("… więcej" / "… more") when rendered live in browser.
   * Skips waiting when description is already expanded or running on static snapshots.
   */
  async function expandCollapsedDescriptionIfNeeded(descElement, utils) {
    if (!descElement) return;
    const card = descElement.closest("[componentkey]") || descElement.parentElement;
    if (!card || !card.querySelectorAll) return;

    const btnCandidates = card.querySelectorAll(
      'button[data-testid="expandable-text-button"], button.jobs-description__footer-button, button.show-more-less-html__button--more, button'
    );

    let expandBtn = null;
    for (const btn of btnCandidates) {
      const testId = btn.getAttribute("data-testid") || "";
      const txt = cleanTextSafe(utils, btn.textContent).toLowerCase();
      if (testId === "expandable-text-button") {
        if (!/mniej|less/i.test(txt)) {
          expandBtn = btn;
          break;
        }
      } else if (/^(?:…|\.\.\.)?\s*(?:więcej|pokaż\s+więcej|see\s+more|show\s+more)$/i.test(txt)) {
        expandBtn = btn;
        break;
      }
    }

    if (!expandBtn || typeof expandBtn.click !== "function") return;

    const beforeLen = (descElement.textContent || "").length;
    try {
      expandBtn.click();
    } catch {
      return;
    }

    if (typeof MutationObserver === "undefined") return;

    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve();
      };
      const observer = new MutationObserver(() => {
        if ((descElement.textContent || "").length > beforeLen) {
          done();
        }
      });
      observer.observe(card, { childList: true, subtree: true, characterData: true });
      const timer = setTimeout(done, 250);
    });
  }

  function extractCompany(scope, ldData, utils) {
    const searchRoot = scope.topCard || scope.detailRoot;
    if (searchRoot) {
      // Legacy / Public selectors scoped to detail view
      const legacySelectors = [
        "div.job-details-jobs-unified-top-card__company-name a",
        "div.job-details-jobs-unified-top-card__company-name",
        "span.job-details-jobs-unified-top-card__company-name",
        "a.topcard__org-name-link",
        "span.topcard__flavor",
      ];
      for (const sel of legacySelectors) {
        const el = searchRoot.querySelector(sel);
        if (el && !isInsideNoiseSlot(el)) {
          const txt = cleanTextSafe(utils, el.textContent);
          if (txt) return { company: txt, selector: sel };
        }
      }

      // SDUI company links (nested <a> in raw HTML or sibling <a> after browser parsing)
      const companyLinks = Array.from(
        searchRoot.querySelectorAll('a[href*="/company/"], a[href*="/school/"]')
      ).filter((el) => !isInsideNoiseSlot(el) && !isInsideLeftJobList(el));

      // Prefer innermost text-bearing link (e.g. <p><a>DataAnnotation</a></p>)
      for (let i = companyLinks.length - 1; i >= 0; i -= 1) {
        const txt = cleanTextSafe(utils, companyLinks[i].textContent);
        if (txt && !/^firma\s+/i.test(txt)) {
          return { company: txt, selector: 'a[href*="/company/"]' };
        }
      }
      for (const link of companyLinks) {
        const txt = cleanTextSafe(utils, link.textContent);
        if (txt) return { company: txt, selector: 'a[href*="/company/"]' };
        const aria = cleanTextSafe(utils, link.getAttribute("aria-label") || "");
        if (aria) {
          return {
            company: aria.replace(/^(?:Firma|Company)\s+/i, "").trim(),
            selector: 'a[href*="/company/"][aria-label]',
          };
        }
      }
    }

    if (!scope.isSplitView && ldData && ldData.hiringOrganization) {
      const org = ldData.hiringOrganization;
      const orgName = typeof org === "string" ? org : org.name;
      if (orgName) {
        return { company: cleanTextSafe(utils, orgName), selector: "jsonld.hiringOrganization" };
      }
    }

    return { company: null, selector: null };
  }

  function looksLikeChipOrMetadataText(txt, utils) {
    if (!txt) return false;
    if (/\d/.test(txt) && /(?:PLN|zł|EUR|€|USD|\$|GBP|£|CHF)/i.test(txt)) return true;
    if (utils && utils.isGenericWorkModel && utils.isGenericWorkModel(txt)) return true;
    if (
      /^(?:pełny\s+etat|niepełny\s+etat|umowa|kontrakt|full[- ]?time|part[- ]?time|contract|temporary|praca\s+tymczasowa)$/i.test(
        txt
      )
    ) {
      return true;
    }
    return false;
  }

  function extractTitle(scope, company, ldData, utils) {
    const searchRoot = scope.topCard || scope.detailRoot;
    if (searchRoot) {
      const headingCandidates = [
        "h1.job-details-jobs-unified-top-card__job-title",
        "h1.top-card-layout__title",
        "h1.topcard__title",
        "div.job-details-jobs-unified-top-card__title-container h1",
        "h2.job-details-jobs-unified-top-card__job-title",
        "h1",
      ];
      for (const sel of headingCandidates) {
        const el = searchRoot.querySelector(sel);
        if (el && !isInsideNoiseSlot(el) && !isInsideLeftJobList(el)) {
          const txt = cleanTextSafe(utils, el.textContent);
          if (txt && !looksLikeChipOrMetadataText(txt, utils)) {
            return { title: txt, selector: sel, titleElement: el };
          }
        }
      }

      // SDUI split-view: topCard contains <p><a href="/jobs/view/...">Title</a></p>
      const viewLinks = Array.from(searchRoot.querySelectorAll('p a[href*="/jobs/view/"]'));
      for (const viewLink of viewLinks) {
        if (isInsideNoiseSlot(viewLink) || isInsideLeftJobList(viewLink)) continue;
        const txt = cleanTextSafe(utils, viewLink.textContent);
        if (txt && !looksLikeChipOrMetadataText(txt, utils)) {
          return {
            title: txt,
            selector: 'topCard p a[href*="/jobs/view/"]',
            titleElement: viewLink,
          };
        }
      }

      // SDUI full-screen: topCard <p> excluding company link, metadata line (·), promoted line
      const paragraphs = Array.from(searchRoot.querySelectorAll("p"));
      for (const p of paragraphs) {
        if (p.closest('a[href*="/company/"], a[href*="/school/"]')) continue;
        if (isInsideNoiseSlot(p)) continue;

        const clone = p.cloneNode(true);
        clone.querySelectorAll('[role="img"], svg, button').forEach((n) => n.remove());
        const txt = cleanTextSafe(utils, clone.textContent);
        if (!txt) continue;
        if (company && txt.toLowerCase() === company.toLowerCase()) continue;
        if (txt.includes("·") || txt.includes("•")) continue;
        if (PROMOTED_HINT_RE.test(txt) || ACTION_OR_NOISE_TEXT_RE.test(txt)) continue;
        if (looksLikeChipOrMetadataText(txt, utils)) continue;
        if (txt.length >= 2 && txt.length <= 160) {
          return { title: txt, selector: "sdui-topcard-p", titleElement: p };
        }
      }
    }

    if (!scope.isSplitView && ldData && ldData.title) {
      return {
        title: cleanTextSafe(utils, ldData.title),
        selector: "jsonld.title",
        titleElement: null,
      };
    }

    if (!scope.isSplitView && document.title) {
      const cleanedDocTitle = document.title
        .replace(/^\(\d+\)\s*/, "")
        .replace(/\s*\|.*LinkedIn.*$/i, "")
        .split("|")[0]
        .trim();
      if (cleanedDocTitle && !/^oferty pracy$/i.test(cleanedDocTitle)) {
        return { title: cleanedDocTitle, selector: "document.title", titleElement: null };
      }
    }

    return { title: null, selector: null, titleElement: null };
  }

  function parseLinkedInLocations(locationRaw) {
    if (!locationRaw || typeof locationRaw !== "string") return [];
    const parts = locationRaw
      .split(/[,;/+]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length <= 1) return parts;

    const cities = parts.filter((part, idx) => {
      if (ADMIN_REGION_RE.test(part)) return false;
      if (idx === parts.length - 1 && COUNTRY_PART_RE.test(part)) return false;
      return true;
    });

    if (cities.length > 0) {
      return Array.from(new Set(cities));
    }
    return Array.from(new Set(parts));
  }

  function extractMetadataAndChips(scope, title, titleElement, ldData, utils) {
    let workModel = null;
    let workModelDetails = null;
    let locationRaw = null;
    let experienceLevelRaw = null;
    let contractTypeRaw = null;
    let salaryRaw = null;
    let salaryMin = null;
    let salaryMax = null;
    let salaryCurrency = "PLN";
    let salaryPeriod = "month";
    const techStack = [];
    const matchedSelectors = [];

    const pushTech = (val) => {
      if (!val) return;
      const clean = cleanTextSafe(utils, val);
      if (clean && clean.length >= 1 && clean.length <= 60 && !techStack.includes(clean)) {
        techStack.push(clean);
      }
    };

    const applyWorkModelText = (txt, isParen = false) => {
      if (!txt || !utils || typeof utils.detectWorkModel !== "function") return;
      const detected = utils.detectWorkModel(txt);
      if (!detected) return;
      if (!workModel) {
        workModel = detected;
      }
      if (!isParen && !workModelDetails) {
        const hasDetails = utils.hasWorkModelDetails
          ? utils.hasWorkModelDetails(txt)
          : !utils.isGenericWorkModel || !utils.isGenericWorkModel(txt);
        if (hasDetails) {
          workModelDetails = txt;
        }
      }
    };

    const applyLocationText = (txt) => {
      if (!txt || locationRaw) return;
      let candidate = cleanTextSafe(utils, txt);
      const parenMatch = candidate.match(PAREN_WORK_MODEL_RE);
      if (parenMatch) {
        applyWorkModelText(parenMatch[1], true);
        candidate = candidate.replace(PAREN_WORK_MODEL_RE, "").trim();
      }
      if (candidate && !METADATA_HINT_RE.test(candidate) && !PROMOTED_HINT_RE.test(candidate)) {
        locationRaw = candidate;
      }
    };

    const applySalaryCandidate = (txt) => {
      if (!txt || salaryRaw) return;
      if (PREMIUM_NOISE_RE.test(txt)) return;
      if (!/(?:PLN|zł|EUR|€|USD|\$|GBP|£|CHF)/i.test(txt)) return;
      if (/^\s*0\s*zł\b/i.test(txt)) return;
      if (!utils || typeof utils.parseSalary !== "function") return;
      const parsed = utils.parseSalary(txt);
      if (parsed && (parsed.min != null || parsed.max != null)) {
        salaryRaw = parsed.raw;
        salaryMin = parsed.min;
        salaryMax = parsed.max;
        salaryCurrency = parsed.currency || "PLN";
        salaryPeriod = parsed.period || "month";
        matchedSelectors.push("linkedin-salary");
      }
    };

    const searchRoot = scope.topCard || scope.detailRoot;

    // 1. SDUI TopCard metadata line ("Polska · 2 tyg. temu · 18 kandydatów..." or "Lublin, Woj. Lubelskie, Polska · 3 mies. temu · ...")
    if (searchRoot) {
      const paragraphs = Array.from(searchRoot.querySelectorAll("p"));
      for (const p of paragraphs) {
        if (isInsideNoiseSlot(p)) continue;
        const fullTxt = cleanTextSafe(utils, p.textContent);
        if (!fullTxt || PROMOTED_HINT_RE.test(fullTxt) || PREMIUM_NOISE_RE.test(fullTxt)) continue;
        if ((fullTxt.includes("·") || fullTxt.includes("•")) && METADATA_HINT_RE.test(fullTxt)) {
          const firstSpan = p.querySelector("span");
          const rawLoc = firstSpan
            ? cleanTextSafe(utils, firstSpan.textContent)
            : fullTxt.split(/[·•]/)[0].trim();
          applyLocationText(rawLoc);
          matchedSelectors.push("sdui-metadata-line");
          break;
        }
      }

      // 2. SDUI TopCard chips / preference pills (e.g. "Praca zdalna", "Pełny etat", "Praca hybrydowa", "Niepełny etat", salary chips)
      const chipElements = Array.from(searchRoot.querySelectorAll("a, button, li"));
      for (const el of chipElements) {
        if (isInsideNoiseSlot(el) || isInsideLeftJobList(el)) continue;
        const href = el.getAttribute("href") || "";
        if (href.includes("/company/") || href.includes("/school/")) {
          continue;
        }
        if (titleElement && el === titleElement) {
          continue;
        }
        const txt = cleanTextSafe(utils, el.textContent);
        if (!txt || txt.length > 90) continue;
        if (href.includes("/jobs/view/") && title && txt.toLowerCase() === title.toLowerCase()) {
          continue;
        }
        if (ACTION_OR_NOISE_TEXT_RE.test(txt) || PREMIUM_NOISE_RE.test(txt)) continue;

        applyWorkModelText(txt, false);
        if (!experienceLevelRaw && utils && utils.detectExperienceLevel) {
          const exp = utils.detectExperienceLevel(txt);
          if (exp) experienceLevelRaw = exp;
        }
        if (!contractTypeRaw && utils && utils.detectContractType) {
          const ct = utils.detectContractType(txt);
          if (ct) contractTypeRaw = ct;
        }
        applySalaryCandidate(txt);
      }
    }

    // 3. Legacy Ember / Public SSR meta badges (strictly scoped to detailRoot!)
    if (scope.detailRoot) {
      const metaBadges = scope.detailRoot.querySelectorAll(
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
        if (isInsideNoiseSlot(b) || isInsideLeftJobList(b)) return;
        const txt = cleanTextSafe(utils, b.textContent);
        if (!txt || PREMIUM_NOISE_RE.test(txt)) return;

        const parenMatch = txt.match(PAREN_WORK_MODEL_RE);
        if (parenMatch) {
          applyWorkModelText(parenMatch[1], true);
          const stripped = txt.replace(PAREN_WORK_MODEL_RE, "").trim();
          applyLocationText(stripped);
        }

        if (utils && utils.detectWorkModel && utils.detectWorkModel(txt)) {
          applyWorkModelText(txt, Boolean(parenMatch));
        } else if (
          !locationRaw &&
          !/applicant|aplikuj|ago|temu|reposted|odnowiono|skills?:|umiejętności:/i.test(txt)
        ) {
          if (
            /poland|polska|warsaw|warszawa|krakow|kraków|wroclaw|wrocław|gdansk|gdańsk|poznan|poznań|lublin|europe|united states/i.test(
              txt
            ) ||
            txt.includes(",")
          ) {
            applyLocationText(txt);
          }
        }

        if (!experienceLevelRaw && utils && utils.detectExperienceLevel) {
          const expDetected = utils.detectExperienceLevel(txt);
          if (expDetected) experienceLevelRaw = expDetected;
        }

        if (!contractTypeRaw && utils && utils.detectContractType) {
          const contractDetected = utils.detectContractType(txt);
          if (contractDetected) contractTypeRaw = contractDetected;
        }

        if (/^(?:skills|umiejętności)\s*:/i.test(txt)) {
          const rawSkills = txt.replace(/^(?:skills|umiejętności)\s*:/i, "");
          rawSkills.split(/[,·•]+/).forEach((s) => pushTech(s));
        }

        applySalaryCandidate(txt);
      });

      // Legacy salary container
      if (!salaryRaw) {
        const salaryContainer = scope.detailRoot.querySelector(
          'div.job-details-jobs-unified-top-card__job-insight span[class*="salary"], div.job-details-preferences-and-skills span'
        );
        if (salaryContainer && !isInsideNoiseSlot(salaryContainer)) {
          applySalaryCandidate(cleanTextSafe(utils, salaryContainer.textContent));
        }
      }

      // Public LinkedIn job view criteria items
      const criteriaItems = scope.detailRoot.querySelectorAll("li.description__job-criteria-item");
      criteriaItems.forEach((item) => {
        const headerEl = item.querySelector("h3");
        const valEl = item.querySelector("span.description__job-criteria-text, span");
        const header = headerEl ? cleanTextSafe(utils, headerEl.textContent).toLowerCase() : "";
        const val = valEl ? cleanTextSafe(utils, valEl.textContent) : "";
        if (!val) return;
        if (header.includes("seniority") || header.includes("poziom")) {
          if (!experienceLevelRaw) {
            experienceLevelRaw =
              (utils && utils.detectExperienceLevel && utils.detectExperienceLevel(val)) || val;
            matchedSelectors.push("li.description__job-criteria-item");
          }
        } else if (
          header.includes("employment") ||
          header.includes("zatrudnienia") ||
          header.includes("rodzaj")
        ) {
          if (!contractTypeRaw && utils && utils.detectContractType) {
            const detected = utils.detectContractType(val);
            contractTypeRaw = detected || (/\bcontract\b/i.test(val) ? "B2B" : null);
          }
        }
      });

      // Legacy skills pills
      const skillElements = scope.detailRoot.querySelectorAll(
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
          if (isInsideNoiseSlot(el)) return;
          const txt = cleanTextSafe(utils, el.textContent);
          if (txt && !/^\d+\s+of\s+\d+|skills?|show\s+more|pokaż/i.test(txt)) {
            pushTech(txt);
          }
        });
      }
    }

    if (!experienceLevelRaw && title && utils && utils.detectExperienceLevel) {
      experienceLevelRaw = utils.detectExperienceLevel(title);
    }

    if (!scope.isSplitView && ldData) {
      if (!contractTypeRaw && ldData.employmentType && utils && utils.detectContractType) {
        const empStr = Array.isArray(ldData.employmentType)
          ? ldData.employmentType.join(", ")
          : String(ldData.employmentType);
        contractTypeRaw = utils.detectContractType(empStr);
      }
      if (!salaryRaw && ldData.baseSalary && utils && utils.parseBaseSalary) {
        const parsedBs = utils.parseBaseSalary(ldData.baseSalary);
        if (parsedBs && (parsedBs.min != null || parsedBs.max != null || parsedBs.raw)) {
          salaryRaw = parsedBs.raw;
          salaryMin = parsedBs.min;
          salaryMax = parsedBs.max;
          salaryCurrency = parsedBs.currency || "PLN";
          salaryPeriod = parsedBs.period || "month";
        }
      }
    }

    const locations = parseLinkedInLocations(locationRaw);

    return {
      workModel,
      workModelDetails,
      locationRaw,
      locations,
      experienceLevelRaw,
      contractTypeRaw,
      salaryRaw,
      salaryMin,
      salaryMax,
      salaryCurrency,
      salaryPeriod,
      techStack,
      matchedSelectors,
    };
  }

  function classifyDescriptionHeading(rawText) {
    if (!rawText) return null;
    const clean = rawText.replace(/[:\-–\s]+$/g, "").trim();
    if (!clean || clean.length < 2 || clean.length > 75) return null;

    if (NICE_HEADING_RE.test(clean)) return "nice";
    if (BENEFITS_HEADING_RE.test(clean)) return "benefits";
    if (MUST_HEADING_RE.test(clean)) return "must";
    if (RESPONSIBILITIES_HEADING_RE.test(clean)) return "responsibilities";
    if (STOP_HEADING_RE.test(clean)) return "stop";
    return null;
  }

  /**
   * Normalizes SDUI <strong>Heading<br><br></strong> and standalone "Heading:<br>" nodes into <h3>
   * inside the cloned description DOM, and extracts categorized bullet lists.
   */
  function processDescriptionNode(descElement, utils) {
    const cloned = descElement.cloneNode(true);

    // Strip LinkedIn noise inside description container
    cloned
      .querySelectorAll(
        'button, [data-testid="expandable-text-button"], [class*="feedback"], [class*="applicant"], [class*="similar"], [class*="footer"], [class*="share"], [class*="banner"]'
      )
      .forEach((n) => n.remove());

    const sanitized =
      utils && typeof utils.sanitizeDomNode === "function"
        ? utils.sanitizeDomNode(cloned)
        : cloned;

    // Strip generated/obfuscated class attributes from description HTML
    sanitized.removeAttribute("class");
    sanitized.querySelectorAll("*").forEach((el) => el.removeAttribute("class"));

    // Promote standalone heading nodes (<strong>...</strong> or short text ending in ':') to <h3>
    const childNodes = Array.from(sanitized.childNodes || []);
    for (const node of childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = node.tagName.toLowerCase();
        if (tag === "strong" || tag === "b") {
          const txt = cleanTextSafe(utils, node.textContent);
          const cls = classifyDescriptionHeading(txt);
          const looksLikeHeading =
            cls !== null ||
            (txt.length >= 3 &&
              txt.length <= 65 &&
              !/[.,;!?]$/.test(txt) &&
              (txt.endsWith(":") || txt.split(/\s+/).length <= 6));
          if (looksLikeHeading) {
            const h3 = document.createElement("h3");
            h3.textContent = txt.replace(/:\s*$/, "");
            sanitized.replaceChild(h3, node);
          }
        }
      } else if (node.nodeType === Node.TEXT_NODE) {
        const txt = cleanTextSafe(utils, node.textContent);
        if (txt && txt.endsWith(":") && txt.length <= 65) {
          const cls = classifyDescriptionHeading(txt);
          if (cls !== null) {
            const h3 = document.createElement("h3");
            h3.textContent = txt.replace(/:\s*$/, "");
            sanitized.replaceChild(h3, node);
          }
        }
      }
    }

    // Walk normalized children to collect must_have_raw, nice_to_have_raw, benefits_raw
    const mustHave = [];
    const niceToHave = [];
    const benefits = [];
    const allBullets = [];
    let currentSection = null;

    const pushUnique = (arr, item) => {
      if (!item || item.length < 3 || item.length > 350) return;
      if (!arr.includes(item)) arr.push(item);
    };

    const walkSections = (rootNode) => {
      for (const child of Array.from(rootNode.childNodes || [])) {
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        const tag = child.tagName.toLowerCase();

        if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4" || tag === "h5" || tag === "h6") {
          const headingTxt = cleanTextSafe(utils, child.textContent);
          if (DESC_HEADING_RE.test(headingTxt)) continue;
          const cls = classifyDescriptionHeading(headingTxt);
          currentSection = cls;
          continue;
        }

        if (tag === "ul" || tag === "ol") {
          const items = child.querySelectorAll("li");
          items.forEach((li) => {
            const itemTxt = cleanTextSafe(utils, li.textContent);
            if (!itemTxt) return;
            pushUnique(allBullets, itemTxt);
            if (currentSection === "must") pushUnique(mustHave, itemTxt);
            else if (currentSection === "nice") pushUnique(niceToHave, itemTxt);
            else if (currentSection === "benefits") pushUnique(benefits, itemTxt);
          });
          continue;
        }

        if (tag === "div" || tag === "section" || tag === "p") {
          walkSections(child);
        }
      }
    };

    walkSections(sanitized);

    const descriptionHtml = sanitized.innerHTML;
    const descriptionText =
      utils && typeof utils.elementToStructuredText === "function"
        ? utils.elementToStructuredText(sanitized)
        : cleanTextSafe(utils, sanitized.textContent);

    const requirementsRaw =
      mustHave.length > 0 || niceToHave.length > 0
        ? Array.from(new Set([...mustHave, ...niceToHave]))
        : allBullets;

    return {
      descriptionHtml,
      descriptionText,
      mustHave,
      niceToHave,
      benefits,
      requirementsRaw,
    };
  }

  async function extractLinkedIn() {
    const utils = (window.KandidFlow && window.KandidFlow.utils) || {};
    const scope = resolveDetailScope(utils);
    const matchedSelectors = [];
    if (scope.mode !== "none") {
      matchedSelectors.push(`scope:${scope.mode}`);
    }

    const canonicalUrl = resolveCanonicalUrl(utils, scope.detailRoot, scope.topCard);
    const ldData =
      !scope.isSplitView && utils.getJobPostingJsonLd
        ? utils.getJobPostingJsonLd(document)
        : null;
    if (ldData) {
      matchedSelectors.push('script[type="application/ld+json"]');
    }

    const descElement = findDescriptionElement(scope.detailRoot);

    // Guard: non-job LinkedIn pages (/feed/, /messaging/, /in/...)
    if (!scope.detailRoot && !descElement) {
      return {
        source_url: canonicalUrl,
        source_portal: "linkedin",
        title: null,
        company: null,
        location_raw: null,
        locations: [],
        work_model: null,
        work_model_details: null,
        salary_raw: null,
        salary_min: null,
        salary_max: null,
        salary_currency: "PLN",
        salary_period: "month",
        description_html: null,
        description_text: "",
        requirements_raw: [],
        tech_stack_raw: [],
        must_have_raw: [],
        nice_to_have_raw: [],
        benefits_raw: [],
        experience_level_raw: null,
        contract_type_raw: null,
        application_deadline: null,
        custom_metadata: {
          page_title: document.title,
          extracted_at: new Date().toISOString(),
          extractor_version: VERSION,
          raw_selectors: matchedSelectors,
          extra_info: "no_offer_detected",
        },
      };
    }

    if (descElement) {
      await expandCollapsedDescriptionIfNeeded(descElement, utils);
      matchedSelectors.push("description");
    }

    const { company, selector: companySel } = extractCompany(scope, ldData, utils);
    if (companySel) matchedSelectors.push(companySel);

    const { title, selector: titleSel, titleElement } = extractTitle(scope, company, ldData, utils);
    if (titleSel) matchedSelectors.push(titleSel);

    const meta = extractMetadataAndChips(scope, title, titleElement, ldData, utils);
    matchedSelectors.push(...meta.matchedSelectors);

    let descriptionHtml = null;
    let descriptionText = "";
    let mustHave = [];
    let niceToHave = [];
    let benefits = [];
    let requirements = [];

    if (descElement) {
      const processed = processDescriptionNode(descElement, utils);
      descriptionHtml = processed.descriptionHtml;
      descriptionText = processed.descriptionText;
      mustHave = processed.mustHave;
      niceToHave = processed.niceToHave;
      benefits = processed.benefits;
      requirements = processed.requirementsRaw;
    }

    const applicationDeadline =
      !scope.isSplitView && utils.extractDeadline
        ? utils.extractDeadline(document, ldData)
        : null;
    if (applicationDeadline) {
      matchedSelectors.push("deadline");
    }

    return {
      source_url: canonicalUrl,
      source_portal: "linkedin",
      title: title,
      company: company,
      location_raw: meta.locationRaw,
      locations: meta.locations,
      work_model: meta.workModel,
      work_model_details: meta.workModelDetails,
      salary_raw: meta.salaryRaw,
      salary_min: meta.salaryMin,
      salary_max: meta.salaryMax,
      salary_currency: meta.salaryCurrency,
      salary_period: meta.salaryPeriod,
      description_html: descriptionHtml,
      description_text: descriptionText,
      requirements_raw: requirements,
      tech_stack_raw: meta.techStack,
      must_have_raw: mustHave,
      nice_to_have_raw: niceToHave,
      benefits_raw: benefits,
      experience_level_raw: meta.experienceLevelRaw,
      contract_type_raw: meta.contractTypeRaw,
      application_deadline: applicationDeadline,
      custom_metadata: {
        page_title: document.title,
        extracted_at: new Date().toISOString(),
        extractor_version: VERSION,
        raw_selectors: matchedSelectors,
        extra_info: `Extracted via LinkedIn strategy (${scope.mode}${scope.isSplitView ? ", split-view" : ", full-screen"})`,
      },
    };
  }

  return extractLinkedIn;
});
