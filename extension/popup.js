/**
 * KandidFlow — Browser Extension Popup Controller
 * Manages extraction display, duplicate checking, settings, and inbox submission.
 * Strictly enforces supported portals whitelist (Pracuj.pl, Just Join IT, the:protocol, No Fluff Jobs, LinkedIn).
 */

document.addEventListener("DOMContentLoaded", async () => {
  // Supported Job Boards Whitelist Configuration
  const SUPPORTED_PORTALS = [
    {
      id: "pracuj",
      name: "Pracuj.pl",
      pattern: /(^|\.)pracuj\.pl$/i,
      domainDisplay: "pracuj.pl",
      url: "https://www.pracuj.pl",
    },
    {
      id: "justjoin",
      name: "Just Join IT",
      pattern: /(^|\.)justjoin\.it$/i,
      domainDisplay: "justjoin.it",
      url: "https://justjoin.it",
    },
    {
      id: "theprotocol",
      name: "the:protocol",
      pattern: /(^|\.)theprotocol\.it$/i,
      domainDisplay: "theprotocol.it",
      url: "https://theprotocol.it",
    },
    {
      id: "nofluffjobs",
      name: "No Fluff Jobs",
      pattern: /(^|\.)nofluffjobs\.com$/i,
      domainDisplay: "nofluffjobs.com",
      url: "https://nofluffjobs.com",
    },
    {
      id: "linkedin",
      name: "LinkedIn",
      pattern: /(^|\.)linkedin\.com$/i,
      domainDisplay: "linkedin.com",
      url: "https://www.linkedin.com",
    },
  ];

  // DOM Elements — Header & Navigation
  const mainView = document.getElementById("main-view");
  const settingsView = document.getElementById("settings-view");
  const toggleThemeBtn = document.getElementById("toggle-theme-btn");
  const themeIconSun = document.getElementById("theme-icon-sun");
  const themeIconMoon = document.getElementById("theme-icon-moon");
  const toggleSettingsBtn = document.getElementById("toggle-settings-btn");
  const backToMainBtn = document.getElementById("back-to-main-btn");
  const connectionIndicator = document.getElementById("connection-indicator");
  const indicatorText = connectionIndicator.querySelector(".indicator-text");

  // DOM Elements — Views (Supported vs Unsupported vs Manual)
  const supportedContent = document.getElementById("supported-content");
  const unsupportedView = document.getElementById("unsupported-view");
  const currentDomainText = document.getElementById("current-domain-text");
  const openManualEntryBtn = document.getElementById("open-manual-entry-btn");
  const openManualFromSupportedBtn = document.getElementById("open-manual-from-supported-btn");
  const manualEntryView = document.getElementById("manual-entry-view");
  const manualBackBtn = document.getElementById("manual-back-btn");

  // DOM Elements — Manual Entry Form
  const manualTitleInput = document.getElementById("manual-title");
  const manualCompanyInput = document.getElementById("manual-company");
  const manualSalaryMinInput = document.getElementById("manual-salary-min");
  const manualSalaryMaxInput = document.getElementById("manual-salary-max");
  const manualSalaryCurrencySelect = document.getElementById("manual-salary-currency");
  const manualSalaryPeriodSelect = document.getElementById("manual-salary-period");
  const manualRatingStarsContainer = document.getElementById("manual-rating-stars");
  const manualRatingTextHint = document.getElementById("manual-rating-text-hint");
  const manualSourceNameInput = document.getElementById("manual-source-name");
  const manualSourceUrlInput = document.getElementById("manual-source-url");
  const manualDescriptionInput = document.getElementById("manual-description");
  const manualSaveBtn = document.getElementById("manual-save-btn");
  const manualSaveSpinner = document.getElementById("manual-save-spinner");
  const manualSaveBtnText = document.getElementById("manual-save-btn-text");
  const manualStatusMessage = document.getElementById("manual-status-message");
  const manualPostSaveActions = document.getElementById("manual-post-save-actions");
  const manualAddAnotherBtn = document.getElementById("manual-add-another-btn");

  // DOM Elements — Offer Preview
  const portalBadge = document.getElementById("portal-badge");
  const workModelBadge = document.getElementById("work-model-badge");
  const salaryBadge = document.getElementById("salary-badge");
  const deadlineBadge = document.getElementById("deadline-badge");
  const jobTitleEl = document.getElementById("job-title");
  const jobCompanyEl = document.getElementById("job-company");
  const jobLocationEl = document.getElementById("job-location");
  const canonicalUrlEl = document.getElementById("canonical-url");

  // DOM Elements — Duplicate Check & Actions
  const duplicateBanner = document.getElementById("duplicate-banner");
  const duplicateIcon = document.getElementById("duplicate-icon");
  const duplicateTitle = document.getElementById("duplicate-title");
  const duplicateDesc = document.getElementById("duplicate-desc");
  const ratingStarsContainer = document.getElementById("rating-stars");
  const ratingTextHint = document.getElementById("rating-text-hint");
  const customNotesEl = document.getElementById("custom-notes");
  const saveJobBtn = document.getElementById("save-job-btn");
  const saveSpinner = document.getElementById("save-spinner");
  const saveBtnText = document.getElementById("save-btn-text");
  const statusMessage = document.getElementById("status-message");
  const dashboardLinkWrapper = document.getElementById("dashboard-link-wrapper");
  const dashboardLink = document.getElementById("dashboard-link");
  const manualDashboardLink = document.getElementById("manual-dashboard-link");

  function deriveDashboardUrl(backendUrl) {
    try {
      const parsed = new URL(backendUrl || DEFAULT_BACKEND_URL);
      if (parsed.port === "8000") {
        parsed.port = "5173";
      }
      return parsed.origin;
    } catch {
      return "http://localhost:5173";
    }
  }

  function updateDashboardLinks(backendUrl) {
    const dashboardUrl = deriveDashboardUrl(backendUrl);
    if (dashboardLink) {
      dashboardLink.href = dashboardUrl;
    }
    if (manualDashboardLink) {
      manualDashboardLink.href = dashboardUrl;
    }
  }

  // DOM Elements — Settings
  const backendUrlInput = document.getElementById("backend-url");
  const apiTokenInput = document.getElementById("api-token");
  const toggleTokenVisibilityBtn = document.getElementById("toggle-token-visibility");
  const tokenEyeOpenIcon = document.getElementById("token-eye-open");
  const tokenEyeClosedIcon = document.getElementById("token-eye-closed");
  const testConnectionBtn = document.getElementById("test-connection-btn");
  const testSpinner = document.getElementById("test-spinner");
  const testConnectionResult = document.getElementById("test-connection-result");
  const saveSettingsBtn = document.getElementById("save-settings-btn");
  const settingsStatus = document.getElementById("settings-status-message");

  // Theme Management (aligned with frontend/src/hooks/useTheme.ts — dark by default)
  const THEME_STORAGE_KEY = "kandid_theme";
  let currentTheme = "dark";

  function applyTheme(theme) {
    currentTheme = theme === "light" ? "light" : "dark";
    const isDark = currentTheme === "dark";
    document.documentElement.classList.toggle("dark", isDark);

    if (toggleThemeBtn) {
      const label = isDark ? "Przełącz na tryb jasny" : "Przełącz na tryb ciemny";
      toggleThemeBtn.setAttribute("aria-checked", isDark ? "true" : "false");
      toggleThemeBtn.setAttribute("aria-label", label);
      toggleThemeBtn.title = label;
    }
    if (themeIconSun && themeIconMoon) {
      themeIconSun.classList.toggle("hidden", !isDark);
      themeIconMoon.classList.toggle("hidden", isDark);
    }
  }

  async function loadStoredTheme() {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      return new Promise((resolve) => {
        chrome.storage.local.get([THEME_STORAGE_KEY], (res) => {
          resolve(res[THEME_STORAGE_KEY] === "light" ? "light" : "dark");
        });
      });
    }
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      return saved === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  }

  function persistTheme(theme) {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ [THEME_STORAGE_KEY]: theme });
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }

  applyTheme(await loadStoredTheme());

  if (toggleThemeBtn) {
    toggleThemeBtn.addEventListener("click", () => {
      const nextTheme = currentTheme === "dark" ? "light" : "dark";
      applyTheme(nextTheme);
      persistTheme(nextTheme);
    });
  }

  // State
  let currentPayload = null;
  let activeTab = null;
  let isCurrentPageSupported = false;
  let isManualEntryActive = false;
  let manualReturnView = "unsupported";
  let selectedRating = 1;
  let manualSelectedRating = 1;

  const RATING_LABELS = {
    1: "1 — Mało ważna",
    2: "2 — Umiarkowanie ważna",
    3: "3 — Ważna",
    4: "4 — Bardzo ważna",
    5: "5 — Priorytetowa",
  };

  const DEFAULT_BACKEND_URL = "http://localhost:8000";
  const DEFAULT_API_TOKEN = "kandid_dev_secret_token_replace_in_production_32chars";
  const CURRENT_EXTRACTOR_VERSION = "1.4.1";

  const HOST_PORT_RE = /^([a-zA-Z0-9.-]+):(\d+)(?:[/?#].*)?$/;
  const SCHEME_PREFIX_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/;

  /**
   * Creates an interactive 1-5 star rating controller bound to a container and hint label.
   */
  function createRatingController(containerEl, hintEl, onChange) {
    let activeRating = 1;
    const buttons = containerEl ? Array.from(containerEl.querySelectorAll(".star-btn")) : [];

    function updateUI(rating, isPreview = false) {
      if (!containerEl) return;

      containerEl.setAttribute("data-active-color", String(rating));
      if (!isPreview) {
        containerEl.setAttribute("data-rating", String(rating));
      }

      buttons.forEach((btn) => {
        const btnRating = parseInt(btn.dataset.rating, 10);
        btn.classList.toggle("active", btnRating <= rating);
        if (!isPreview) {
          btn.setAttribute("aria-checked", btnRating === rating ? "true" : "false");
        }
      });

      if (hintEl) {
        hintEl.textContent = RATING_LABELS[rating] || `${rating}`;
      }
    }

    function setControlRating(rating) {
      const clamped = Math.max(1, Math.min(5, parseInt(rating, 10) || 1));
      activeRating = clamped;
      updateUI(clamped, false);
      if (typeof onChange === "function") {
        onChange(clamped);
      }
    }

    if (containerEl) {
      buttons.forEach((btn) => {
        const btnRating = parseInt(btn.dataset.rating, 10);

        btn.addEventListener("click", () => {
          setControlRating(btnRating);
        });

        btn.addEventListener("mouseenter", () => {
          updateUI(btnRating, true);
        });

        btn.addEventListener("focus", () => {
          updateUI(btnRating, true);
        });
      });

      containerEl.addEventListener("mouseleave", () => {
        updateUI(activeRating, false);
      });

      containerEl.addEventListener("focusout", (event) => {
        if (!containerEl.contains(event.relatedTarget)) {
          updateUI(activeRating, false);
        }
      });
    }

    return { setRating: setControlRating };
  }

  const mainRatingController = createRatingController(ratingStarsContainer, ratingTextHint, (rating) => {
    selectedRating = rating;
  });
  const manualRatingController = createRatingController(
    manualRatingStarsContainer,
    manualRatingTextHint,
    (rating) => {
      manualSelectedRating = rating;
    }
  );

  /**
   * Sets the active selected rating (clamped between 1 and 5) and updates UI.
   */
  function setRating(rating) {
    mainRatingController.setRating(rating);
  }

  /**
   * Sets the active manual-entry rating (clamped between 1 and 5) and updates UI.
   */
  function setManualRating(rating) {
    manualRatingController.setRating(rating);
  }

  /**
   * Returns true if the URL belongs to an internal/system browser page.
   */
  function isSystemTabUrl(urlStr) {
    if (!urlStr || typeof urlStr !== "string") return true;
    const lower = urlStr.trim().toLowerCase();
    return (
      lower.startsWith("chrome://") ||
      lower.startsWith("chrome-extension://") ||
      lower.startsWith("edge://") ||
      lower.startsWith("about:") ||
      lower.startsWith("file://")
    );
  }

  /**
   * Validates and normalizes an optional HTTP(S) URL matching backend ExtractedJobPayload rules.
   */
  function normalizeOptionalHttpUrl(rawUrl) {
    const clean = (rawUrl || "").trim();
    if (!clean) {
      return { valid: true, value: null };
    }
    if (/\s/.test(clean)) {
      return { valid: false, error: "Adres URL nie może zawierać spacji." };
    }

    let candidate = clean;
    if (clean.includes("://")) {
      const scheme = clean.slice(0, clean.indexOf("://")).toLowerCase();
      if (scheme !== "http" && scheme !== "https") {
        return { valid: false, error: "Dozwolone są wyłącznie adresy http:// lub https://." };
      }
    } else {
      const hostPortMatch = HOST_PORT_RE.exec(clean);
      if (
        hostPortMatch &&
        (hostPortMatch[1].includes(".") || hostPortMatch[1].toLowerCase() === "localhost")
      ) {
        candidate = `https://${clean}`;
      } else if (SCHEME_PREFIX_RE.test(clean)) {
        return { valid: false, error: "Dozwolone są wyłącznie adresy http:// lub https://." };
      } else if (!clean.includes(".")) {
        return { valid: false, error: "Podaj poprawny adres URL (np. https://example.com)." };
      } else {
        candidate = `https://${clean}`;
      }
    }

    try {
      const parsed = new URL(candidate);
      if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
        return { valid: false, error: "Podaj poprawny adres URL (http:// lub https://)." };
      }
      return { valid: true, value: candidate };
    } catch {
      return { valid: false, error: "Podaj poprawny adres URL (http:// lub https://)." };
    }
  }

  /**
   * Extracts hostname from a given URL string safely.
   */
  function getTabDomain(urlStr) {
    if (!urlStr) return "";
    try {
      const parsed = new URL(urlStr);
      return parsed.hostname.toLowerCase();
    } catch {
      return "";
    }
  }

  /**
   * Matches URL hostname against configured supported portals.
   */
  function findSupportedPortal(urlStr) {
    const domain = getTabDomain(urlStr);
    if (!domain) return null;
    return SUPPORTED_PORTALS.find((p) => p.pattern.test(domain)) || null;
  }

  /**
   * Retrieves configured backend URL and API token from storage.
   */
  async function getStoredConfig() {
    return new Promise((resolve) => {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(["backendUrl", "apiToken"], (res) => {
          resolve({
            backendUrl: (res.backendUrl || DEFAULT_BACKEND_URL).replace(/\/+$/, ""),
            apiToken: res.apiToken || DEFAULT_API_TOKEN,
          });
        });
      } else {
        resolve({
          backendUrl: DEFAULT_BACKEND_URL,
          apiToken: DEFAULT_API_TOKEN,
        });
      }
    });
  }

  /**
   * Updates connection indicator status pill.
   */
  function updateConnectionStatus(status, text) {
    connectionIndicator.className = `connection-pill ${status}`;
    indicatorText.textContent = text;
  }

  /**
   * Translates internal portal key to Polish display name.
   */
  function getPortalDisplayName(portal) {
    switch (portal) {
      case "justjoin":
        return "Just Join IT";
      case "pracuj":
        return "Pracuj.pl";
      case "theprotocol":
        return "the:protocol";
      case "nofluffjobs":
        return "No Fluff Jobs";
      case "linkedin":
        return "LinkedIn";
      default:
        return "Inna strona";
    }
  }

  /**
   * Translates work model to Polish display string.
   */
  function getWorkModelDisplayName(model) {
    switch (model) {
      case "remote":
        return "Praca zdalna";
      case "hybrid":
        return "Praca hybrydowa";
      case "onsite":
        return "Praca w biurze";
      default:
        return model;
    }
  }

  /**
   * Checks basic connection to the KandidFlow backend (without offer duplicate check).
   * Used when on unsupported or system pages to update the header status indicator.
   */
  async function checkBackendConnection() {
    updateConnectionStatus("checking", "Weryfikacja...");
    const { backendUrl, apiToken } = await getStoredConfig();

    try {
      const pingUrl = `${backendUrl}/api/v1/inbox/check?url=${encodeURIComponent("https://kandidflow.local/health-check")}`;
      const response = await fetch(pingUrl, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiToken}`,
          "X-API-Token": apiToken,
        },
      });

      if (response.ok) {
        updateConnectionStatus("connected", "Połączono");
      } else if (response.status === 401) {
        updateConnectionStatus("disconnected", "Błąd tokenu");
      } else {
        updateConnectionStatus("disconnected", `Błąd (${response.status})`);
      }
    } catch {
      updateConnectionStatus("disconnected", "Brak połączenia");
    }
  }

  /**
   * Activates the Unsupported Page View and hides the extraction card & form.
   */
  function showUnsupportedView(tabUrl, isSystemPage) {
    isCurrentPageSupported = false;
    isManualEntryActive = false;
    currentPayload = null;
    setRating(1);

    manualEntryView.classList.add("hidden");
    supportedContent.classList.add("hidden");
    unsupportedView.classList.remove("hidden");

    if (isSystemPage) {
      currentDomainText.textContent = "Strona systemowa przeglądarki";
    } else {
      const domain = getTabDomain(tabUrl) || tabUrl || "Nieznana domena";
      currentDomainText.textContent = domain;
    }

    // Ensure save button is disabled
    saveJobBtn.disabled = true;
  }

  /**
   * Activates the Supported Page View and shows extraction components.
   */
  function showSupportedView() {
    isCurrentPageSupported = true;
    isManualEntryActive = false;
    manualEntryView.classList.add("hidden");
    unsupportedView.classList.add("hidden");
    supportedContent.classList.remove("hidden");
    if (openManualFromSupportedBtn) {
      openManualFromSupportedBtn.classList.add("hidden");
    }
  }

  function showManualStatus(type, text) {
    manualStatusMessage.textContent = text;
    manualStatusMessage.className = `status-banner ${type}`;
    manualStatusMessage.classList.remove("hidden");
  }

  function hideManualStatus() {
    manualStatusMessage.textContent = "";
    manualStatusMessage.className = "status-banner hidden";
  }

  /**
   * Resets all manual entry inputs and pre-fills source metadata from the active tab.
   */
  function resetManualEntryForm() {
    manualTitleInput.value = "";
    manualCompanyInput.value = "";
    manualSalaryMinInput.value = "";
    manualSalaryMaxInput.value = "";
    manualSalaryCurrencySelect.value = "PLN";
    manualSalaryPeriodSelect.value = "month";
    manualDescriptionInput.value = "";
    setManualRating(1);

    const tabUrl = activeTab && typeof activeTab.url === "string" ? activeTab.url.trim() : "";
    manualSourceUrlInput.value = /^https?:\/\//i.test(tabUrl) ? tabUrl : "";

    const tabTitle = activeTab && typeof activeTab.title === "string" ? activeTab.title.trim() : "";
    manualSourceNameInput.value = !isSystemTabUrl(tabUrl) ? tabTitle.slice(0, 255) : "";

    hideManualStatus();
    manualPostSaveActions.classList.add("hidden");
    manualSaveSpinner.classList.add("hidden");
    manualSaveBtn.disabled = false;
    manualSaveBtnText.textContent = "Zapisz i sparsuj ofertę";
  }

  /**
   * Opens the Manual Job Entry view from either Unsupported or Supported (no_offer_detected) view.
   */
  function openManualEntryView(returnTo) {
    manualReturnView = returnTo || (isCurrentPageSupported ? "supported" : "unsupported");
    isManualEntryActive = true;

    unsupportedView.classList.add("hidden");
    supportedContent.classList.add("hidden");
    manualEntryView.classList.remove("hidden");

    resetManualEntryForm();
  }

  /**
   * Closes the Manual Job Entry view and restores the originating view.
   */
  function closeManualEntryView() {
    isManualEntryActive = false;
    manualEntryView.classList.add("hidden");

    if (manualReturnView === "supported") {
      unsupportedView.classList.add("hidden");
      supportedContent.classList.remove("hidden");
    } else {
      supportedContent.classList.add("hidden");
      unsupportedView.classList.remove("hidden");
    }
  }

  /**
   * Injects content scripts into tab if not already present or outdated.
   */
  async function ensureContentScriptInjected(tabId) {
    try {
      // First ping to check if listener already responds with current version
      const pingResponse = await chrome.tabs.sendMessage(tabId, { action: "PING" }).catch(() => null);
      if (pingResponse && pingResponse.status === "ok" && pingResponse.version === CURRENT_EXTRACTOR_VERSION) {
        return true;
      }

      // If not responding or outdated, inject files sequentially
      await chrome.scripting.executeScript({
        target: { tabId },
        files: [
          "src/utils.js",
          "src/extractors/fallback.js",
          "src/extractors/justjoin.js",
          "src/extractors/pracuj.js",
          "src/extractors/nofluffjobs.js",
          "src/extractors/linkedin.js",
          "src/extractors/theprotocol.js",
          "src/content.js",
        ],
      });
      return true;
    } catch (err) {
      console.warn("[KandidFlow] Failed to inject content scripts:", err);
      return false;
    }
  }

  /**
   * Queries the active tab DOM for job offer data on supported portals.
   */
  async function extractSupportedTabData(tab) {
    try {
      await ensureContentScriptInjected(tab.id);

      const response = await chrome.tabs.sendMessage(tab.id, { action: "EXTRACT_PAGE_DATA" }).catch((err) => {
        console.error("Message error:", err);
        return null;
      });

      if (!response || !response.success || !response.payload) {
        // Fallback info from active tab directly
        currentPayload = {
          source_url: tab.url,
          source_portal: "generic",
          title: tab.title || "Oferta pracy",
          company: null,
          locations: [],
          description_text: "",
          requirements_raw: [],
        };
      } else {
        currentPayload = response.payload;
      }

      setRating(1);
      renderExtractedOffer(currentPayload);
      if (currentPayload.custom_metadata && currentPayload.custom_metadata.extra_info === "no_offer_detected") {
        await checkBackendConnection();
        return;
      }
      await checkDuplicateOffer(currentPayload);
    } catch (error) {
      console.error("[KandidFlow] Error during extraction init:", error);
      jobTitleEl.textContent = "Wystąpił błąd podczas wczytywania oferty.";
    }
  }

  /**
   * Renders the extracted job offer details into the popup card.
   */
  function renderExtractedOffer(payload) {
    if (!payload) return;

    const portal = payload.source_portal || "generic";

    // Handle supported LinkedIn pages without an active job offer (e.g. /feed/, /messaging/)
    if (payload.custom_metadata && payload.custom_metadata.extra_info === "no_offer_detected") {
      portalBadge.textContent = getPortalDisplayName(portal);
      portalBadge.className = `badge portal-${portal}`;
      workModelBadge.classList.add("hidden");
      salaryBadge.classList.add("hidden");
      deadlineBadge.classList.add("hidden");
      jobTitleEl.textContent = "Nie wykryto otwartej oferty pracy";
      jobCompanyEl.textContent = "Otwórz konkretną ofertę pracy na LinkedIn";
      jobLocationEl.textContent = "—";
      canonicalUrlEl.textContent = payload.source_url || "—";
      canonicalUrlEl.title = payload.source_url || "";
      duplicateBanner.className = "alert-banner warning";
      duplicateBanner.classList.remove("hidden");
      duplicateIcon.dataset.icon = "info";
      duplicateTitle.textContent = "Otwórz szczegóły oferty pracy";
      duplicateDesc.textContent = "Przejdź do widoku oferty lub wybierz ogłoszenie z listy na LinkedIn.";
      if (openManualFromSupportedBtn) {
        openManualFromSupportedBtn.classList.remove("hidden");
      }
      saveJobBtn.disabled = true;
      return;
    }

    if (openManualFromSupportedBtn) {
      openManualFromSupportedBtn.classList.add("hidden");
    }

    // Portal Badge
    portalBadge.textContent = getPortalDisplayName(portal);
    portalBadge.className = `badge portal-${portal}`;

    // Work Model Badge
    if (payload.work_model) {
      workModelBadge.textContent = getWorkModelDisplayName(payload.work_model);
      workModelBadge.classList.remove("hidden");
    } else {
      workModelBadge.classList.add("hidden");
    }

    // Salary Badge
    const hasValidRawSalary = payload.salary_raw && typeof payload.salary_raw === "string" && !payload.salary_raw.includes("[object");
    const hasValidMinSalary = typeof payload.salary_min === "number" && !isNaN(payload.salary_min);
    const hasValidMaxSalary = typeof payload.salary_max === "number" && !isNaN(payload.salary_max);

    if (hasValidRawSalary) {
      salaryBadge.textContent = payload.salary_raw;
      salaryBadge.classList.remove("hidden");
    } else if (hasValidMinSalary || hasValidMaxSalary) {
      const minStr = hasValidMinSalary ? payload.salary_min.toLocaleString("pl-PL") : "";
      const maxStr = hasValidMaxSalary ? payload.salary_max.toLocaleString("pl-PL") : "";
      const range = minStr && maxStr ? `${minStr} - ${maxStr}` : minStr || maxStr;
      salaryBadge.textContent = `${range} ${payload.salary_currency || "PLN"}`;
      salaryBadge.classList.remove("hidden");
    } else {
      salaryBadge.classList.add("hidden");
    }

    // Deadline Badge
    if (payload.application_deadline) {
      deadlineBadge.textContent = `Termin: ${payload.application_deadline}`;
      deadlineBadge.classList.remove("hidden");
    } else {
      deadlineBadge.classList.add("hidden");
    }

    // Title & Company
    jobTitleEl.textContent = payload.title || "Oferta pracy bez tytułu";
    jobCompanyEl.textContent = payload.company || "Pracodawca nieokreślony";

    // Location
    const cleanLocs = (payload.locations || [])
      .map((l) => (l || "").replace(/^[.,\s;/-]+|[.,\s;/-]+$/g, "").trim())
      .filter((l) => l.length > 1 && l !== "." && l !== ",");
    const cleanRaw = (payload.location_raw || "")
      .replace(/\+\d+\s*Lokalizacj[ae]/gi, "")
      .replace(/^[.,\s;/-]+|[.,\s;/-]+$/g, "")
      .trim();

    if (cleanLocs.length > 0) {
      jobLocationEl.textContent = cleanLocs.join(", ");
    } else if (cleanRaw && cleanRaw !== "." && cleanRaw !== ",") {
      jobLocationEl.textContent = cleanRaw;
    } else {
      jobLocationEl.textContent = "Lokalizacja niepodana";
    }

    // Canonical URL
    canonicalUrlEl.textContent = payload.source_url || "—";
    canonicalUrlEl.title = payload.source_url || "";

    // Enable Save Button
    saveJobBtn.disabled = false;
  }

  /**
   * Checks whether the current offer is already captured in the backend.
   */
  async function checkDuplicateOffer(payload) {
    if (!payload || !payload.title || !payload.company) {
      duplicateBanner.className = "alert-banner success";
      duplicateIcon.dataset.icon = "success";
      duplicateTitle.textContent = "Nowa oferta — gotowa do zapisania";
      duplicateDesc.textContent = "Tej oferty nie ma jeszcze w Twoim panelu rekrutacji.";
      saveBtnText.textContent = "Zapisz ofertę w KandidFlow";
      return;
    }

    updateConnectionStatus("checking", "Weryfikacja...");
    duplicateBanner.classList.remove("hidden", "warning", "success");
    duplicateBanner.classList.add("info");
    duplicateIcon.dataset.icon = "loading";
    duplicateTitle.textContent = "Sprawdzanie duplikatów w bazie...";
    duplicateDesc.textContent = "Trwa łączenie z serwerem KandidFlow...";

    const { backendUrl, apiToken } = await getStoredConfig();

    try {
      const params = new URLSearchParams();
      params.append("title", payload.title);
      params.append("company", payload.company);
      if (payload.application_deadline) {
        params.append("application_deadline", payload.application_deadline);
      }
      const checkUrl = `${backendUrl}/api/v1/inbox/check?${params.toString()}`;
      const response = await fetch(checkUrl, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiToken}`,
          "X-API-Token": apiToken,
        },
      });

      if (!response.ok) {
        if (response.status === 401) {
          updateConnectionStatus("disconnected", "Błąd tokenu");
          duplicateBanner.className = "alert-banner warning";
          duplicateIcon.dataset.icon = "key";
          duplicateTitle.textContent = "Błąd autoryzacji (HTTP 401)";
          duplicateDesc.textContent = "Wprowadź prawidłowy EXTENSION_API_TOKEN w ustawieniach.";
          return;
        }
        throw new Error(`Serwer zwrócił status ${response.status}`);
      }

      updateConnectionStatus("connected", "Połączono");
      const data = await response.json();

      if (data.exists) {
        duplicateBanner.className = "alert-banner warning";
        duplicateIcon.dataset.icon = "warning";
        duplicateTitle.textContent = "Ta oferta znajduje się już w bazie KandidFlow";
        const statusMap = {
          inbox: "Oczekuje w kolejce (inbox)",
          parsing: "Przetwarzanie przez AI",
          failed_parsing: "Błąd parsowania",
          ready: "Gotowa do aplikacji",
          applied: "Aplikowano",
          interview: "W trakcie rozmów",
          offer: "Oferta pracy",
          rejected: "Odrzucona",
          archived: "Zarchiwizowana",
        };
        const statusLabel = statusMap[data.status] || data.status || "w toku";
        duplicateDesc.textContent = `Status: ${statusLabel}${data.company_name ? ` • ${data.company_name}` : ""}`;
        saveBtnText.textContent = "Zaktualizuj / Zapisz ponownie";
      } else {
        duplicateBanner.className = "alert-banner success";
        duplicateIcon.dataset.icon = "success";
        duplicateTitle.textContent = "Nowa oferta — gotowa do zapisania";
        duplicateDesc.textContent = "Tej oferty nie ma jeszcze w Twoim panelu rekrutacji.";
        saveBtnText.textContent = "Zapisz ofertę w KandidFlow";
      }
    } catch (err) {
      updateConnectionStatus("disconnected", "Brak połączenia");
      duplicateBanner.className = "alert-banner warning";
      duplicateIcon.dataset.icon = "warning";
      duplicateTitle.textContent = "Brak połączenia z KandidFlow";
      duplicateDesc.textContent = "Upewnij się, że serwer backendu działa pod adresem " + backendUrl;
    }
  }

  /**
   * Submits the extracted job offer to the backend inbox.
   */
  async function saveJobOffer() {
    if (!currentPayload) return;

    saveJobBtn.disabled = true;
    saveSpinner.classList.remove("hidden");
    saveBtnText.textContent = "Zapisywanie w KandidFlow...";
    statusMessage.classList.add("hidden");

    const { backendUrl, apiToken } = await getStoredConfig();
    const notesValue = customNotesEl.value.trim();

    // Prepare complete payload conforming strictly to ExtractedJobPayload
    const payload = {
      source_url: currentPayload.source_url,
      source_portal: currentPayload.source_portal || "generic",
      title: currentPayload.title || null,
      company: currentPayload.company || null,
      location_raw: currentPayload.location_raw || null,
      locations: currentPayload.locations || [],
      work_model: currentPayload.work_model || null,
      work_model_details: currentPayload.work_model_details || null,
      salary_raw: currentPayload.salary_raw || null,
      salary_min: currentPayload.salary_min != null ? Math.round(currentPayload.salary_min) : null,
      salary_max: currentPayload.salary_max != null ? Math.round(currentPayload.salary_max) : null,
      salary_currency: currentPayload.salary_currency || "PLN",
      salary_period: currentPayload.salary_period || "month",
      description_html: currentPayload.description_html || null,
      description_text: currentPayload.description_text || "",
      requirements_raw: currentPayload.requirements_raw || [],
      tech_stack_raw: currentPayload.tech_stack_raw || [],
      must_have_raw: currentPayload.must_have_raw || [],
      nice_to_have_raw: currentPayload.nice_to_have_raw || [],
      benefits_raw: currentPayload.benefits_raw || [],
      experience_level_raw: currentPayload.experience_level_raw || null,
      contract_type_raw: currentPayload.contract_type_raw || null,
      application_deadline: currentPayload.application_deadline || null,
      notes: notesValue || null,
      rating: selectedRating,
      custom_metadata: currentPayload.custom_metadata || null,
    };

    try {
      const response = await fetch(`${backendUrl}/api/v1/inbox`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiToken}`,
          "X-API-Token": apiToken,
        },
        body: JSON.stringify(payload),
      });

      saveSpinner.classList.add("hidden");

      if (!response.ok) {
        const errorData = await response.text();
        statusMessage.textContent = `Błąd zapisu (${response.status}): ${errorData}`;
        statusMessage.className = "status-banner error";
        statusMessage.classList.remove("hidden");
        saveJobBtn.disabled = false;
        saveBtnText.textContent = "Zapisz ofertę w KandidFlow";
        return;
      }

      await response.json();

      statusMessage.textContent = "Zapisano pomyślnie! Oferta trafiła do kolejki KandidFlow.";
      statusMessage.className = "status-banner success";
      statusMessage.classList.remove("hidden");

      saveBtnText.textContent = "Oferta zapisana";
      saveJobBtn.disabled = true;

      // Reset rating to default state (1)
      setRating(1);

      dashboardLinkWrapper.classList.remove("hidden");
    } catch (err) {
      saveSpinner.classList.add("hidden");
      saveJobBtn.disabled = false;
      saveBtnText.textContent = "Spróbuj zapisać ponownie";

      statusMessage.textContent = `Błąd sieci: ${err.message}. Sprawdź konfigurację serwera.`;
      statusMessage.className = "status-banner error";
      statusMessage.classList.remove("hidden");
    }
  }

  function parseOptionalSalaryInt(rawValue) {
    const trimmed = (rawValue || "").trim();
    if (!trimmed) {
      return { valid: true, value: null };
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) {
      return { valid: false, error: "Zarobki muszą być liczbą nieujemną." };
    }
    return { valid: true, value: Math.round(num) };
  }

  /**
   * Validates and submits a manually entered job offer to the backend inbox.
   */
  async function saveManualJobOffer() {
    hideManualStatus();
    manualPostSaveActions.classList.add("hidden");

    const title = manualTitleInput.value.trim() || null;
    const company = manualCompanyInput.value.trim() || null;
    const descriptionText = manualDescriptionInput.value.trim();

    if (!descriptionText && !title) {
      showManualStatus("error", "Podaj opis oferty lub nazwę stanowiska.");
      return;
    }

    const salaryMinParsed = parseOptionalSalaryInt(manualSalaryMinInput.value);
    if (!salaryMinParsed.valid) {
      showManualStatus("error", salaryMinParsed.error);
      return;
    }

    const salaryMaxParsed = parseOptionalSalaryInt(manualSalaryMaxInput.value);
    if (!salaryMaxParsed.valid) {
      showManualStatus("error", salaryMaxParsed.error);
      return;
    }

    if (
      salaryMinParsed.value !== null &&
      salaryMaxParsed.value !== null &&
      salaryMinParsed.value > salaryMaxParsed.value
    ) {
      showManualStatus("error", "Minimalne wynagrodzenie nie może być większe niż maksymalne.");
      return;
    }

    const normalizedUrl = normalizeOptionalHttpUrl(manualSourceUrlInput.value);
    if (!normalizedUrl.valid) {
      showManualStatus("error", normalizedUrl.error);
      return;
    }

    const sourceName = manualSourceNameInput.value.trim().slice(0, 255) || null;
    const salaryCurrency = manualSalaryCurrencySelect.value || "PLN";
    const salaryPeriod = manualSalaryPeriodSelect.value || "month";

    manualSaveBtn.disabled = true;
    manualSaveSpinner.classList.remove("hidden");
    manualSaveBtnText.textContent = "Zapisywanie w KandidFlow...";

    const { backendUrl, apiToken } = await getStoredConfig();

    const payload = {
      source_url: normalizedUrl.value,
      source_portal: "generic",
      source_name: sourceName,
      title,
      company,
      salary_min: salaryMinParsed.value,
      salary_max: salaryMaxParsed.value,
      salary_currency: salaryCurrency,
      salary_period: salaryPeriod,
      description_text: descriptionText,
      rating: manualSelectedRating,
      notes: null,
      custom_metadata: {
        page_title: activeTab && activeTab.title ? activeTab.title : null,
        extracted_at: new Date().toISOString(),
        extractor_version: CURRENT_EXTRACTOR_VERSION,
        raw_selectors: [],
        extra_info: "manual_entry",
      },
    };

    try {
      const response = await fetch(`${backendUrl}/api/v1/inbox`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiToken}`,
          "X-API-Token": apiToken,
        },
        body: JSON.stringify(payload),
      });

      manualSaveSpinner.classList.add("hidden");

      if (!response.ok) {
        let errorDetail = "";
        try {
          const errJson = await response.json();
          if (typeof errJson.detail === "string") {
            errorDetail = errJson.detail;
          } else if (Array.isArray(errJson.detail)) {
            errorDetail = errJson.detail.map((item) => item.msg || JSON.stringify(item)).join("; ");
          } else {
            errorDetail = JSON.stringify(errJson);
          }
        } catch {
          errorDetail = await response.text();
        }
        showManualStatus("error", `Błąd zapisu (${response.status}): ${errorDetail}`);
        manualSaveBtn.disabled = false;
        manualSaveBtnText.textContent = "Zapisz i sparsuj ofertę";
        return;
      }

      await response.json();
      updateConnectionStatus("connected", "Połączono");
      showManualStatus("success", "Oferta została zapisana i trafiła do kolejki parsowania AI.");
      manualPostSaveActions.classList.remove("hidden");
      manualSaveBtn.disabled = false;
      manualSaveBtnText.textContent = "Zapisz i sparsuj ofertę";
    } catch (err) {
      manualSaveSpinner.classList.add("hidden");
      manualSaveBtn.disabled = false;
      manualSaveBtnText.textContent = "Zapisz i sparsuj ofertę";
      showManualStatus("error", `Błąd sieci: ${err.message}. Sprawdź konfigurację serwera.`);
    }
  }

  // Event Listeners — Main View & Manual Entry Actions
  saveJobBtn.addEventListener("click", saveJobOffer);
  if (openManualEntryBtn) {
    openManualEntryBtn.addEventListener("click", () => openManualEntryView("unsupported"));
  }
  if (openManualFromSupportedBtn) {
    openManualFromSupportedBtn.addEventListener("click", () => openManualEntryView("supported"));
  }
  if (manualBackBtn) {
    manualBackBtn.addEventListener("click", closeManualEntryView);
  }
  if (manualSaveBtn) {
    manualSaveBtn.addEventListener("click", saveManualJobOffer);
  }
  if (manualAddAnotherBtn) {
    manualAddAnotherBtn.addEventListener("click", resetManualEntryForm);
  }

  // Settings View Navigation
  function showSettings() {
    mainView.classList.remove("active");
    settingsView.classList.remove("hidden");
    settingsView.classList.add("active");
  }

  function showMain() {
    settingsView.classList.add("hidden");
    settingsView.classList.remove("active");
    mainView.classList.add("active");

    if (isManualEntryActive) {
      unsupportedView.classList.add("hidden");
      supportedContent.classList.add("hidden");
      manualEntryView.classList.remove("hidden");
    } else {
      manualEntryView.classList.add("hidden");
    }
  }

  toggleSettingsBtn.addEventListener("click", showSettings);
  backToMainBtn.addEventListener("click", showMain);

  // Portal cards click handler to open websites in new tabs
  document.querySelectorAll(".portal-card").forEach((card) => {
    const openUrl = () => {
      const targetUrl = card.dataset.url;
      if (targetUrl && typeof chrome !== "undefined" && chrome.tabs) {
        chrome.tabs.create({ url: targetUrl });
      }
    };
    card.addEventListener("click", openUrl);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openUrl();
      }
    });
  });

  // Toggle Password Visibility
  toggleTokenVisibilityBtn.addEventListener("click", () => {
    const isPassword = apiTokenInput.type === "password";
    apiTokenInput.type = isPassword ? "text" : "password";
    if (tokenEyeOpenIcon && tokenEyeClosedIcon) {
      tokenEyeOpenIcon.classList.toggle("hidden", isPassword);
      tokenEyeClosedIcon.classList.toggle("hidden", !isPassword);
    }
    const label = isPassword ? "Ukryj token" : "Pokaż token";
    toggleTokenVisibilityBtn.title = label;
    toggleTokenVisibilityBtn.setAttribute("aria-label", label);
  });

  // Load Saved Settings into Form
  const currentConfig = await getStoredConfig();
  backendUrlInput.value = currentConfig.backendUrl;
  apiTokenInput.value = currentConfig.apiToken;
  updateDashboardLinks(currentConfig.backendUrl);

  // Test Connection Action in Settings
  testConnectionBtn.addEventListener("click", async () => {
    const testUrl = backendUrlInput.value.trim().replace(/\/+$/, "");
    const testToken = apiTokenInput.value.trim();

    testSpinner.classList.remove("hidden");
    testConnectionResult.textContent = "Testowanie...";
    testConnectionResult.className = "test-result-text";

    try {
      const response = await fetch(`${testUrl}/api/v1/inbox/check?url=${encodeURIComponent("https://kandidflow.local/health-check")}`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${testToken}`,
          "X-API-Token": testToken,
        },
      });

      testSpinner.classList.add("hidden");

      if (response.ok) {
        testConnectionResult.textContent = "✓ Połączenie udane!";
        testConnectionResult.className = "test-result-text success";
      } else if (response.status === 401) {
        testConnectionResult.textContent = "✗ Błędny token (HTTP 401)";
        testConnectionResult.className = "test-result-text error";
      } else {
        testConnectionResult.textContent = `✗ Błąd serwera (HTTP ${response.status})`;
        testConnectionResult.className = "test-result-text error";
      }
    } catch {
      testSpinner.classList.add("hidden");
      testConnectionResult.textContent = "✗ Nie można połączyć";
      testConnectionResult.className = "test-result-text error";
    }
  });

  // Save Settings Action
  saveSettingsBtn.addEventListener("click", () => {
    const backendUrl = backendUrlInput.value.trim().replace(/\/+$/, "") || DEFAULT_BACKEND_URL;
    const apiToken = apiTokenInput.value.trim() || DEFAULT_API_TOKEN;

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      chrome.storage.local.set({ backendUrl, apiToken }, () => {
        updateDashboardLinks(backendUrl);
        settingsStatus.textContent = "Ustawienia zostały pomyślnie zapisane.";
        settingsStatus.className = "status-banner success";
        settingsStatus.classList.remove("hidden");

        setTimeout(() => {
          settingsStatus.classList.add("hidden");
          showMain();
          // Refresh connection or duplicate check with updated settings
          if (isCurrentPageSupported && currentPayload && currentPayload.title && currentPayload.company) {
            checkDuplicateOffer(currentPayload);
          } else {
            checkBackendConnection();
          }
        }, 700);
      });
    }
  });

  // Main Initialization Workflow
  async function initPopup() {
    try {
      if (typeof chrome === "undefined" || !chrome.tabs) {
        showUnsupportedView("http://localhost", false);
        await checkBackendConnection();
        return;
      }

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      activeTab = tab;

      if (!tab || !tab.url) {
        showUnsupportedView("", true);
        await checkBackendConnection();
        return;
      }

      const tabUrl = tab.url;
      const isSystemPage = isSystemTabUrl(tabUrl);

      if (isSystemPage) {
        showUnsupportedView(tabUrl, true);
        await checkBackendConnection();
        return;
      }

      const matchedPortal = findSupportedPortal(tabUrl);

      if (!matchedPortal) {
        // Domain is not on the supported job boards whitelist
        showUnsupportedView(tabUrl, false);
        await checkBackendConnection();
        return;
      }

      // Domain IS supported — proceed to extraction and duplicate check
      showSupportedView();
      await extractSupportedTabData(tab);
    } catch (err) {
      console.error("[KandidFlow] Error during popup initialization:", err);
      showUnsupportedView("", false);
      await checkBackendConnection();
    }
  }

  // Launch popup initialization
  await initPopup();
});
