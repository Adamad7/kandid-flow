import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "../../lib/api";
import type {
  AchievementsSectionBlock,
  CandidateContactInfo,
  CandidateProfileRead,
  CandidateProfileUpdate,
  CandidateSectionBlock,
  CertificatesSectionBlock,
  ClauseSectionBlock,
  CustomSectionBlock,
  EducationSectionBlock,
  ExperienceSectionBlock,
  InterestsSectionBlock,
  LanguagesSectionBlock,
  ProjectsSectionBlock,
  SectionDefaultConfig,
  SectionGenerationMode,
  SkillsSectionBlock,
  SummarySectionBlock,
  TrainingsSectionBlock,
} from "../../types";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";
import { toAnchorRect, useConfirm, useToast } from "../ui/FeedbackProvider";
import { KnowledgeBaseAIModal } from "./KnowledgeBaseAIModal";
import {
  DEFAULT_SECTION_MODES,
  STANDARD_SECTION_DEFAULTS,
  STANDARD_SECTION_TYPES,
  cloneData,
  createDemoProfileDraft,
  ensureStandardSections,
  normalizeDefaultSections,
  sanitizeSections,
  type KBTabId,
} from "./kbHelpers";
import { KBSidebar, getSectionIconComponent } from "./KBSidebar";
import { KBSectionModeSwitch } from "./KBSectionModeSwitch";
import { KBContactSection } from "./sections/KBContactSection";
import { KBDefaultsMatrixSection } from "./sections/KBDefaultsMatrixSection";
import { KBSkillsSection } from "./sections/KBSkillsSection";
import { KBLanguagesSection } from "./sections/KBLanguagesSection";
import {
  KBAchievementsSection,
  KBCertificatesSection,
  KBEducationSection,
  KBExperienceSection,
  KBProjectsSection,
  KBTrainingsSection,
} from "./sections/KBListSections";
import {
  KBClauseSection,
  KBCustomSection,
  KBInterestsSection,
  KBSummarySection,
} from "./sections/KBTextSections";

export { STANDARD_SECTION_DEFAULTS, ensureStandardSections };

export const KnowledgeBaseEditor: React.FC = () => {
  const toast = useToast();
  const confirm = useConfirm();

  const [profile, setProfile] = useState<CandidateProfileRead | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isUninitializedProfile, setIsUninitializedProfile] = useState(false);

  // Active section tab in 2-column master-detail layout
  const [activeTab, setActiveTab] = useState<KBTabId>("contact");

  // Auto-save status tracking
  const [autoSaveStatus, setAutoSaveStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [autoSaveError, setAutoSaveError] = useState<string | null>(null);
  const autoSaveInFlightRef = useRef(false);
  const pendingAutoSaveRef = useRef(false);
  const latestStateRef = useRef<{
    fullName: string;
    contactInfo: CandidateContactInfo;
    defaultSections: SectionDefaultConfig[];
    sections: CandidateSectionBlock[];
  }>({
    fullName: "",
    contactInfo: {},
    defaultSections: [],
    sections: [],
  });

  // Original saved state snapshots for dirty-checking
  const [initialFullName, setInitialFullName] = useState("");
  const [initialContactInfo, setInitialContactInfo] =
    useState<CandidateContactInfo>({});
  const [initialDefaultSections, setInitialDefaultSections] = useState<
    SectionDefaultConfig[]
  >([]);
  const [initialSections, setInitialSections] = useState<
    CandidateSectionBlock[]
  >([]);

  // Current Form State
  const [fullName, setFullName] = useState("");
  const [contactInfo, setContactInfo] = useState<CandidateContactInfo>({});
  const [defaultSections, setDefaultSections] = useState<
    SectionDefaultConfig[]
  >(() => cloneData(DEFAULT_SECTION_MODES));
  const [sections, setSections] = useState<CandidateSectionBlock[]>([]);

  // Header overflow menu ("⋯") state
  const [isOverflowOpen, setIsOverflowOpen] = useState(false);
  const overflowMenuRef = useRef<HTMLDivElement>(null);

  // Reset confirmation modal & AI modal state
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [isAIModalOpen, setIsAIModalOpen] = useState(false);
  const [isDeletingSection, setIsDeletingSection] = useState(false);

  // Close overflow menu on outside click or Escape
  useEffect(() => {
    if (!isOverflowOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        overflowMenuRef.current &&
        !overflowMenuRef.current.contains(event.target as Node)
      ) {
        setIsOverflowOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOverflowOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOverflowOpen]);

  const applyProfileData = useCallback((data: CandidateProfileRead) => {
    setProfile(data);
    setLoadError(null);
    setIsUninitializedProfile(false);

    const fName = data.full_name || "";
    const cInfo = data.contact_info || {};
    const secs = ensureStandardSections(data.sections || []);
    const defSecs = normalizeDefaultSections(data.default_sections);

    setFullName(fName);
    setContactInfo(cInfo);
    setDefaultSections(defSecs);
    setSections(secs);

    setInitialFullName(fName);
    setInitialContactInfo(cloneData(cInfo));
    setInitialDefaultSections(cloneData(defSecs));
    setInitialSections(cloneData(secs));
    setAutoSaveStatus("saved");
    setAutoSaveError(null);
  }, []);

  const fetchProfile = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const data = await api.candidate.get();
      applyProfileData(data);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 404) {
        setIsUninitializedProfile(true);
        const demo = createDemoProfileDraft();
        setFullName(demo.fullName);
        setContactInfo(demo.contactInfo);
        setDefaultSections(demo.defaultSections);
        setSections(demo.sections);

        setInitialFullName(demo.fullName);
        setInitialContactInfo(cloneData(demo.contactInfo));
        setInitialDefaultSections(cloneData(demo.defaultSections));
        setInitialSections(cloneData(demo.sections));
        setAutoSaveStatus("idle");
      } else {
        setLoadError(
          err instanceof ApiError
            ? err.detail
            : err instanceof Error && err.message
              ? err.message
              : "Nie udało się połączyć z serwerem. Sprawdź, czy backend działa poprawnie."
        );
      }
    } finally {
      setIsLoading(false);
    }
  }, [applyProfileData]);

  useEffect(() => {
    void fetchProfile();
  }, [fetchProfile]);

  const isContactDirty =
    fullName !== initialFullName ||
    JSON.stringify(contactInfo) !== JSON.stringify(initialContactInfo);

  const isDefaultsDirty =
    JSON.stringify(defaultSections) !== JSON.stringify(initialDefaultSections);

  const isAnyDirty =
    isContactDirty ||
    isDefaultsDirty ||
    JSON.stringify(sanitizeSections(sections)) !==
      JSON.stringify(sanitizeSections(initialSections));

  useEffect(() => {
    latestStateRef.current = {
      fullName,
      contactInfo,
      defaultSections,
      sections,
    };
  }, [fullName, contactInfo, defaultSections, sections]);

  const performAutoSave = useCallback(async () => {
    if (autoSaveInFlightRef.current) {
      pendingAutoSaveRef.current = true;
      return;
    }

    const snapshot = latestStateRef.current;
    const trimmedName = snapshot.fullName.trim();
    if (!trimmedName) {
      setAutoSaveStatus("error");
      setAutoSaveError("Imię i nazwisko nie może być puste.");
      return;
    }

    const sentContact = cloneData(snapshot.contactInfo);
    const sentDefaults = cloneData(snapshot.defaultSections);
    const sentSections = sanitizeSections(cloneData(snapshot.sections));

    const payload: CandidateProfileUpdate = {
      full_name: trimmedName,
      contact_info: sentContact,
      default_sections: sentDefaults,
      sections: sentSections,
    };

    autoSaveInFlightRef.current = true;
    pendingAutoSaveRef.current = false;
    setAutoSaveStatus("saving");
    setAutoSaveError(null);

    try {
      const updated = await api.candidate.update(payload);
      setProfile(updated);
      setIsUninitializedProfile(false);
      setInitialFullName(trimmedName);
      setInitialContactInfo(sentContact);
      setInitialDefaultSections(sentDefaults);
      setInitialSections(sentSections);

      if (!pendingAutoSaveRef.current) {
        setAutoSaveStatus("saved");
      }
    } catch (err) {
      console.error("Auto-save error:", err);
      const message =
        err instanceof ApiError
          ? err.message
          : "Nie udało się automatycznie zapisać zmian.";
      setAutoSaveStatus("error");
      setAutoSaveError(message);
    } finally {
      autoSaveInFlightRef.current = false;
      if (pendingAutoSaveRef.current) {
        pendingAutoSaveRef.current = false;
        void performAutoSave();
      }
    }
  }, []);

  useEffect(() => {
    if (isLoading || isResetting || isDeletingSection || !isAnyDirty) return;
    const timer = setTimeout(() => {
      void performAutoSave();
    }, 800);
    return () => clearTimeout(timer);
  }, [
    isLoading,
    isResetting,
    isDeletingSection,
    isAnyDirty,
    fullName,
    contactInfo,
    defaultSections,
    sections,
    performAutoSave,
  ]);

  useEffect(() => {
    if (!isAnyDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isAnyDirty]);

  const handleResetConfirm = async () => {
    try {
      setIsResetting(true);
      setResetError(null);
      const updated = await api.candidate.resetDefault();
      applyProfileData(updated);
      setIsResetModalOpen(false);
      setActiveTab("contact");
      toast.success(
        "Przywrócono domyślne dane testowe kandydata (Jan Kowalski)."
      );
    } catch (err: unknown) {
      setResetError(
        err instanceof ApiError
          ? err.detail
          : "Wystąpił błąd podczas przywracania danych testowych."
      );
    } finally {
      setIsResetting(false);
    }
  };

  const handleAISuccess = (updated: CandidateProfileRead) => {
    applyProfileData(updated);
    toast.success("Zaktualizowano bazę wiedzy przy użyciu AI.");
  };

  const getSectionDefaultMode = useCallback(
    (secId: string): SectionGenerationMode => {
      const found = defaultSections.find((ds) => ds.id === secId);
      if (found) return found.mode;
      if (
        [
          "summary",
          "skills",
          "experience",
          "projects",
          "achievements",
          "clause",
        ].includes(secId)
      ) {
        return "ai";
      }
      return "raw";
    },
    [defaultSections]
  );

  const handleSetDefaultSectionMode = useCallback(
    (secId: string, mode: SectionGenerationMode) => {
      setDefaultSections((prev) => {
        const existing = prev.find((ds) => ds.id === secId);
        if (existing) {
          return prev.map((ds) => (ds.id === secId ? { ...ds, mode } : ds));
        }
        return [...prev, { id: secId, mode }];
      });
    },
    []
  );

  const updateSectionTitle = useCallback((secId: string, newTitle: string) => {
    setSections((prev) =>
      prev.map((s) => (s.id === secId ? { ...s, title: newTitle } : s))
    );
  }, []);

  const updateSectionByType = useCallback(
    <T extends CandidateSectionBlock>(
      targetType: T["type"],
      updater: (section: T) => T
    ) => {
      setSections((prev) =>
        prev.map((s) => (s.type === targetType ? updater(s as T) : s))
      );
    },
    []
  );

  const updateCustomSectionById = useCallback(
    (secId: string, updater: (section: CustomSectionBlock) => CustomSectionBlock) => {
      setSections((prev) =>
        prev.map((s) =>
          s.id === secId ? updater(s as CustomSectionBlock) : s
        )
      );
    },
    []
  );

  const handleAddCustomSection = () => {
    const newId = `custom_${Date.now()}`;
    const newSec: CustomSectionBlock = {
      id: newId,
      type: "custom",
      title: "Własna sekcja",
      content: "",
      items: [],
    };
    setSections((prev) => [...prev, newSec]);
    setActiveTab(newId);
  };

  const handleRemoveCustomSection = async (
    secId: string,
    secTitle: string,
    anchorEl: HTMLElement | null
  ) => {
    const label = secTitle.trim() || "Własna sekcja";
    const ok = await confirm({
      title: "Usunąć własną sekcję?",
      description: `Czy na pewno chcesz usunąć sekcję „${label}” wraz z jej zawartością z bazy wiedzy?`,
      confirmLabel: "Usuń sekcję",
      cancelLabel: "Anuluj",
      variant: "destructive",
      anchorRect: toAnchorRect(anchorEl),
    });
    if (!ok) return;

    const isPersisted =
      profile !== null &&
      (initialSections.some((s) => s.id === secId) ||
        initialDefaultSections.some((ds) => ds.id === secId));

    if (!isPersisted) {
      setSections((prev) => prev.filter((s) => s.id !== secId));
      setDefaultSections((prev) => prev.filter((ds) => ds.id !== secId));
      setActiveTab("contact");
      return;
    }

    const effectiveName = initialFullName.trim() || fullName.trim();
    if (!effectiveName) {
      toast.error(
        "Nie można usunąć sekcji, ponieważ pole Imię i nazwisko jest puste."
      );
      return;
    }

    try {
      setIsDeletingSection(true);
      const nextInitialSections = sanitizeSections(initialSections).filter(
        (s) => s.id !== secId
      );
      const nextInitialDefaults = initialDefaultSections.filter(
        (ds) => ds.id !== secId
      );
      const updated = await api.candidate.update({
        full_name: effectiveName,
        contact_info: initialContactInfo,
        default_sections: nextInitialDefaults,
        sections: nextInitialSections,
      });
      setProfile(updated);
      setSections((prev) => prev.filter((s) => s.id !== secId));
      setInitialSections((prev) => prev.filter((s) => s.id !== secId));
      setDefaultSections((prev) => prev.filter((ds) => ds.id !== secId));
      setInitialDefaultSections((prev) =>
        prev.filter((ds) => ds.id !== secId)
      );
      setActiveTab("contact");
      toast.success(`Usunięto sekcję „${label}”.`);
    } catch (err: unknown) {
      toast.error(
        err instanceof ApiError
          ? err.detail
          : "Nie udało się usunąć sekcji z bazy wiedzy."
      );
    } finally {
      setIsDeletingSection(false);
    }
  };

  // Pre-categorize standard and custom sections
  const summarySection = (sections.find(
    (s) => s.id === "summary" || s.type === "summary"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "summary"
    )!.createDefault()) as SummarySectionBlock;
  const skillsSection = (sections.find(
    (s) => s.type === "skills" || s.id === "skills"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "skills"
    )!.createDefault()) as SkillsSectionBlock;
  const expSection = (sections.find(
    (s) => s.type === "experience" || s.id === "experience"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "experience"
    )!.createDefault()) as ExperienceSectionBlock;
  const projectsSection = (sections.find(
    (s) => s.type === "projects" || s.id === "projects"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "projects"
    )!.createDefault()) as ProjectsSectionBlock;
  const eduSection = (sections.find(
    (s) => s.type === "education" || s.id === "education"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "education"
    )!.createDefault()) as EducationSectionBlock;
  const certsSection = (sections.find(
    (s) => s.type === "certificates" || s.id === "certificates"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "certificates"
    )!.createDefault()) as CertificatesSectionBlock;
  const languagesSection = (sections.find(
    (s) => s.type === "languages" || s.id === "languages"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "languages"
    )!.createDefault()) as LanguagesSectionBlock;
  const trainingsSection = (sections.find(
    (s) => s.type === "trainings" || s.id === "trainings"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "trainings"
    )!.createDefault()) as TrainingsSectionBlock;
  const achievementsSection = (sections.find(
    (s) => s.type === "achievements" || s.id === "achievements"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "achievements"
    )!.createDefault()) as AchievementsSectionBlock;
  const interestsSection = (sections.find(
    (s) => s.type === "interests" || s.id === "interests"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "interests"
    )!.createDefault()) as InterestsSectionBlock;
  const clauseSection = (sections.find(
    (s) => s.type === "clause" || s.id === "clause"
  ) ||
    STANDARD_SECTION_DEFAULTS.find(
      (s) => s.id === "clause"
    )!.createDefault()) as ClauseSectionBlock;

  const customSections = useMemo(
    () =>
      sections.filter(
        (s) =>
          s.type !== "pagebreak" &&
          (s.type === "custom" || !STANDARD_SECTION_TYPES.includes(s.type))
      ) as CustomSectionBlock[],
    [sections]
  );

  // Keep activeTab valid if a custom section disappears (e.g. after AI replace)
  useEffect(() => {
    if (
      activeTab !== "contact" &&
      activeTab !== "defaults" &&
      !STANDARD_SECTION_DEFAULTS.some((std) => std.id === activeTab) &&
      !customSections.some((cs) => cs.id === activeTab)
    ) {
      setActiveTab("contact");
    }
  }, [activeTab, customSections]);

  const sectionTitles = useMemo<Record<string, string>>(
    () => ({
      summary: summarySection.title,
      skills: skillsSection.title,
      experience: expSection.title,
      projects: projectsSection.title,
      education: eduSection.title,
      certificates: certsSection.title,
      languages: languagesSection.title,
      trainings: trainingsSection.title,
      achievements: achievementsSection.title,
      interests: interestsSection.title,
      clause: clauseSection.title,
    }),
    [
      summarySection.title,
      skillsSection.title,
      expSection.title,
      projectsSection.title,
      eduSection.title,
      certsSection.title,
      languagesSection.title,
      trainingsSection.title,
      achievementsSection.title,
      interestsSection.title,
      clauseSection.title,
    ]
  );

  const sectionCounts = useMemo<Record<string, number>>(
    () => ({
      experience: (expSection.items || []).length,
      projects: (projectsSection.items || []).length,
      skills: (skillsSection.items || []).length,
      education: (eduSection.items || []).length,
      certificates: (certsSection.items || []).length,
      languages: (languagesSection.items || []).length,
      trainings: (trainingsSection.items || []).length,
      achievements: (achievementsSection.items || []).length,
      interests: (interestsSection.items || []).length,
    }),
    [
      expSection.items,
      projectsSection.items,
      skillsSection.items,
      eduSection.items,
      certsSection.items,
      languagesSection.items,
      trainingsSection.items,
      achievementsSection.items,
      interestsSection.items,
    ]
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-brand-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-medium text-slate-500 dark:text-neutral-400">
            Wczytywanie bazy wiedzy o kandydacie...
          </p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-rose-200 dark:border-transparent p-6 sm:p-8 text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <AlertCircle className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-neutral-100">
              Nie udało się wczytać bazy wiedzy
            </h2>
            <p className="text-sm text-slate-600 dark:text-neutral-400">
              {loadError}
            </p>
          </div>
          <div className="pt-2">
            <Button
              type="button"
              variant="primary"
              onClick={() => void fetchProfile()}
              className="gap-2"
            >
              <RefreshCw className="h-4 w-4" />
              Spróbuj ponownie
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Resolve active section metadata for right-hand workspace header
  const activeCustomSection = customSections.find((cs) => cs.id === activeTab);
  const activeStandardBlock =
    activeTab === "summary"
      ? summarySection
      : activeTab === "skills"
        ? skillsSection
        : activeTab === "experience"
          ? expSection
          : activeTab === "projects"
            ? projectsSection
            : activeTab === "education"
              ? eduSection
              : activeTab === "certificates"
                ? certsSection
                : activeTab === "languages"
                  ? languagesSection
                  : activeTab === "trainings"
                    ? trainingsSection
                    : activeTab === "achievements"
                      ? achievementsSection
                      : activeTab === "interests"
                        ? interestsSection
                        : activeTab === "clause"
                          ? clauseSection
                          : null;

  const activeEditableBlock = activeStandardBlock || activeCustomSection;
  const ActiveIcon = getSectionIconComponent(activeTab);

  const isSavingDisplay =
    autoSaveStatus === "saving" || (isAnyDirty && autoSaveStatus !== "error");

  const renderAutoSavePill = () => {
    if (autoSaveStatus === "error") {
      return (
        <button
          type="button"
          onClick={() => void performAutoSave()}
          title={autoSaveError || "Błąd zapisu automatycznego"}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300 dark:border-transparent dark:hover:bg-rose-900/60 transition-colors cursor-pointer whitespace-nowrap"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Błąd zapisu — Ponów</span>
        </button>
      );
    }

    if (isSavingDisplay) {
      return (
        <span
          role="status"
          aria-live="polite"
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold bg-brand-50 text-brand-700 border border-brand-200/80 dark:bg-brand-500/15 dark:text-brand-300 dark:border-transparent whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
          <span>Zapisywanie…</span>
        </span>
      );
    }

    if (isUninitializedProfile) {
      return (
        <span
          role="status"
          aria-live="polite"
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium bg-stone-100 text-slate-600 border border-slate-200/80 dark:bg-neutral-800 dark:text-neutral-300 dark:border-transparent whitespace-nowrap"
        >
          <span>Wersja robocza</span>
        </span>
      );
    }

    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium bg-stone-100/90 text-slate-600 border border-slate-200/80 dark:bg-neutral-900 dark:text-neutral-300 dark:border-transparent whitespace-nowrap"
      >
        <Check
          className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
          aria-hidden="true"
        />
        <span>Zapisano</span>
      </span>
    );
  };

  const renderActiveSectionBody = () => {
    switch (activeTab) {
      case "contact":
        return (
          <KBContactSection
            fullName={fullName}
            onChangeFullName={setFullName}
            contactInfo={contactInfo}
            onChangeContactInfo={setContactInfo}
            nameError={
              !fullName.trim() && autoSaveStatus === "error"
                ? "Imię i nazwisko nie może być puste."
                : undefined
            }
          />
        );
      case "defaults":
        return (
          <KBDefaultsMatrixSection
            sectionTitles={sectionTitles}
            customSections={customSections}
            getSectionMode={getSectionDefaultMode}
            onSetSectionMode={handleSetDefaultSectionMode}
            onJumpToSection={setActiveTab}
          />
        );
      case "summary":
        return (
          <KBSummarySection
            content={summarySection.content}
            onChange={(content) =>
              updateSectionByType<SummarySectionBlock>("summary", (s) => ({
                ...s,
                content,
              }))
            }
          />
        );
      case "skills":
        return (
          <KBSkillsSection
            items={skillsSection.items || []}
            onChange={(items) =>
              updateSectionByType<SkillsSectionBlock>("skills", (s) => ({
                ...s,
                items,
              }))
            }
          />
        );
      case "experience":
        return (
          <KBExperienceSection
            items={expSection.items || []}
            onChange={(items) =>
              updateSectionByType<ExperienceSectionBlock>("experience", (s) => ({
                ...s,
                items,
              }))
            }
          />
        );
      case "projects":
        return (
          <KBProjectsSection
            items={projectsSection.items || []}
            onChange={(items) =>
              updateSectionByType<ProjectsSectionBlock>("projects", (s) => ({
                ...s,
                items,
              }))
            }
          />
        );
      case "education":
        return (
          <KBEducationSection
            items={eduSection.items || []}
            onChange={(items) =>
              updateSectionByType<EducationSectionBlock>("education", (s) => ({
                ...s,
                items,
              }))
            }
          />
        );
      case "certificates":
        return (
          <KBCertificatesSection
            items={certsSection.items || []}
            onChange={(items) =>
              updateSectionByType<CertificatesSectionBlock>(
                "certificates",
                (s) => ({ ...s, items })
              )
            }
          />
        );
      case "languages":
        return (
          <KBLanguagesSection
            items={languagesSection.items || []}
            onChange={(items) =>
              updateSectionByType<LanguagesSectionBlock>("languages", (s) => ({
                ...s,
                items,
              }))
            }
          />
        );
      case "trainings":
        return (
          <KBTrainingsSection
            items={trainingsSection.items || []}
            onChange={(items) =>
              updateSectionByType<TrainingsSectionBlock>("trainings", (s) => ({
                ...s,
                items,
              }))
            }
          />
        );
      case "achievements":
        return (
          <KBAchievementsSection
            items={achievementsSection.items || []}
            onChange={(items) =>
              updateSectionByType<AchievementsSectionBlock>(
                "achievements",
                (s) => ({ ...s, items })
              )
            }
          />
        );
      case "interests":
        return (
          <KBInterestsSection
            items={interestsSection.items || []}
            onChange={(items) =>
              updateSectionByType<InterestsSectionBlock>("interests", (s) => ({
                ...s,
                items,
              }))
            }
          />
        );
      case "clause":
        return (
          <KBClauseSection
            content={clauseSection.content || ""}
            onChange={(content) =>
              updateSectionByType<ClauseSectionBlock>("clause", (s) => ({
                ...s,
                content,
              }))
            }
          />
        );
      default:
        if (activeCustomSection) {
          return (
            <KBCustomSection
              content={activeCustomSection.content || ""}
              items={activeCustomSection.items || []}
              onChangeContent={(content) =>
                updateCustomSectionById(activeCustomSection.id, (s) => ({
                  ...s,
                  content,
                }))
              }
              onChangeItems={(items) =>
                updateCustomSectionById(activeCustomSection.id, (s) => ({
                  ...s,
                  items,
                }))
              }
            />
          );
        }
        return null;
    }
  };

  return (
    <div className="max-w-6xl mx-auto pb-12 space-y-5">
      {/* Top Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-neutral-800/80">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-neutral-100">
            Baza wiedzy o kandydacie
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-neutral-400 mt-0.5">
            Główny zasób doświadczeń, umiejętności i projektów, z którego AI tworzy dopasowane CV
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {renderAutoSavePill()}

          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => setIsAIModalOpen(true)}
            className="h-9 px-3.5 text-xs sm:text-sm rounded-xl"
          >
            <Sparkles className="h-4 w-4" />
            Uzupełnij za pomocą AI
          </Button>

          {/* Overflow Menu ("⋯") for low-frequency destructive actions */}
          <div ref={overflowMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsOverflowOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={isOverflowOpen}
              aria-label="Więcej opcji bazy wiedzy"
              title="Więcej opcji"
              className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-slate-200/90 dark:border-transparent bg-white dark:bg-neutral-900 text-slate-600 hover:text-slate-900 hover:bg-stone-100 dark:text-neutral-300 dark:hover:text-white dark:hover:bg-neutral-800 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {isOverflowOpen && (
              <div
                role="menu"
                aria-label="Dodatkowe akcje bazy wiedzy"
                className="absolute right-0 mt-1.5 w-60 rounded-xl border border-slate-200/90 dark:border-transparent bg-white dark:bg-neutral-800 shadow-xl py-1.5 z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsOverflowOpen(false);
                    setResetError(null);
                    setIsResetModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:bg-rose-50 dark:focus-visible:bg-rose-950/50"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span>Przywróć dane testowe</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Uninitialized Profile Banner */}
      {isUninitializedProfile && (
        <div className="rounded-xl bg-brand-50/70 border border-brand-200/80 px-4 py-3 text-xs sm:text-sm text-brand-900 dark:bg-brand-950/40 dark:border-transparent dark:text-brand-200 flex items-center gap-3">
          <AlertCircle className="h-4 w-4 text-brand-600 dark:text-brand-400 shrink-0" />
          <span>
            Profil kandydata nie został jeszcze zapisany w bazie danych. Wypełnij
            swoje dane lub użyj funkcji <strong>Uzupełnij za pomocą AI</strong>{" "}
            — zmiany zapiszą się automatycznie.
          </span>
        </div>
      )}

      {/* 2-Column Master-Detail Workspace */}
      <div className="lg:grid lg:grid-cols-[284px_minmax(0,1fr)] lg:gap-6 lg:items-start">
        <KBSidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          sectionTitles={sectionTitles}
          sectionCounts={sectionCounts}
          customSections={customSections}
          onAddCustomSection={handleAddCustomSection}
        />

        {/* Right-Hand Active Section Workspace */}
        <section
          aria-label="Edytor aktywnej sekcji bazy wiedzy"
          className="min-w-0 space-y-4"
        >
          {/* Active Section Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent px-4 py-3.5">
            <div className="flex items-center gap-2.5 flex-1 min-w-0">
              <div className="h-8 w-8 rounded-xl bg-brand-50 dark:bg-brand-500/15 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
                <ActiveIcon className="h-4 w-4" aria-hidden="true" />
              </div>

              {activeEditableBlock ? (
                <input
                  type="text"
                  value={activeEditableBlock.title}
                  onChange={(e) =>
                    updateSectionTitle(activeEditableBlock.id, e.target.value)
                  }
                  placeholder="Tytuł sekcji"
                  aria-label="Tytuł aktywnej sekcji"
                  className="flex-1 min-w-0 text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-neutral-100 bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-brand-500 dark:focus:border-brand-400 outline-none focus:outline-none py-0.5 transition-colors placeholder:text-slate-400 dark:placeholder:text-neutral-500"
                />
              ) : (
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-neutral-100 truncate">
                  {activeTab === "contact"
                    ? "Dane kontaktowe i identyfikacja"
                    : "Domyślne zachowanie sekcji w CV"}
                </h2>
              )}
            </div>

            {activeEditableBlock && (
              <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                <KBSectionModeSwitch
                  mode={getSectionDefaultMode(activeEditableBlock.id)}
                  onChange={(nextMode) =>
                    handleSetDefaultSectionMode(
                      activeEditableBlock.id,
                      nextMode
                    )
                  }
                  ariaLabel={`Domyślny tryb generowania dla sekcji ${activeEditableBlock.title}`}
                  compact
                />

                {activeCustomSection && (
                  <button
                    type="button"
                    disabled={isDeletingSection}
                    onClick={(e) =>
                      void handleRemoveCustomSection(
                        activeCustomSection.id,
                        activeCustomSection.title,
                        e.currentTarget
                      )
                    }
                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:text-neutral-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors cursor-pointer disabled:opacity-50 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
                    title="Usuń własną sekcję"
                    aria-label={`Usuń sekcję ${activeCustomSection.title || "Własna sekcja"}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Active Section Content */}
          {renderActiveSectionBody()}
        </section>
      </div>

      {/* Reset Confirmation Modal */}
      <Modal
        isOpen={isResetModalOpen}
        onClose={() => {
          if (!isResetting) {
            setResetError(null);
            setIsResetModalOpen(false);
          }
        }}
        title="Przywrócenie domyślnych danych testowych"
        description="Czy na pewno chcesz przywrócić domyślne dane testowe? Wszystkie dotychczasowe wpisy w Twojej bazie wiedzy zostaną zastąpione wzorcowymi danymi profilu (Jan Kowalski)."
        maxWidth="md"
      >
        <div className="space-y-4 pt-2">
          {resetError && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-transparent text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{resetError}</span>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-transparent text-xs text-rose-800 dark:text-rose-300 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
            <p className="leading-relaxed">
              Ta operacja jest nieodwracalna. Wszystkie zmodyfikowane lub dodane
              przez Ciebie sekcje, doświadczenia i projekty zostaną zastąpione
              standardowym zestawem demonstracyjnym.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-neutral-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setResetError(null);
                setIsResetModalOpen(false);
              }}
              disabled={isResetting}
            >
              Anuluj
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleResetConfirm()}
              disabled={isResetting}
              isLoading={isResetting}
              className="bg-rose-600 hover:bg-rose-700 text-white gap-2"
            >
              <RotateCcw className="h-4 w-4" />
              Tak, przywróć dane
            </Button>
          </div>
        </div>
      </Modal>

      {/* Knowledge Base AI Fill Modal */}
      <KnowledgeBaseAIModal
        isOpen={isAIModalOpen}
        onClose={() => setIsAIModalOpen(false)}
        onSuccess={handleAISuccess}
      />
    </div>
  );
};
