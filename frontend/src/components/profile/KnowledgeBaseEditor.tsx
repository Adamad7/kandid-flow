import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  User,
  Plus,
  Trash2,
  Save,
  Check,
  AlertCircle,
  Briefcase,
  Code,
  GraduationCap,
  Award,
  ShieldCheck,
  FolderPlus,
  Edit2,
  Sparkles,
  Cpu,
  FolderGit2,
  FileText,
  FileCode,
  RotateCcw,
  Languages,
  BookOpen,
  Trophy,
  Heart,
  X,
  RefreshCw,
} from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { SUGGESTED_LANGUAGE_LEVELS } from "../../lib/constants";
import type {
  CandidateContactInfo,
  CandidateProfileRead,
  CandidateProfileUpdate,
  CandidateSectionBlock,
  CertificateItem,
  EducationItem,
  ExperienceItem,
  ProjectItem,
  LanguageItem,
  TrainingItem,
  AchievementItem,
  SkillsSectionBlock,
  ExperienceSectionBlock,
  ProjectsSectionBlock,
  EducationSectionBlock,
  CertificatesSectionBlock,
  LanguagesSectionBlock,
  TrainingsSectionBlock,
  AchievementsSectionBlock,
  InterestsSectionBlock,
  SummarySectionBlock,
  ClauseSectionBlock,
  CustomSectionBlock,
  SectionDefaultConfig,
  SectionGenerationMode,
} from "../../types";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Textarea } from "../ui/Textarea";
import { DateInput } from "../ui/DateInput";
import { Modal } from "../ui/Modal";
import { KnowledgeBaseAIModal } from "./KnowledgeBaseAIModal";

export const STANDARD_SECTION_DEFAULTS: {
  id: string;
  type: CandidateSectionBlock["type"];
  title: string;
  createDefault: () => CandidateSectionBlock;
}[] = [
  {
    id: "summary",
    type: "summary",
    title: "O mnie",
    createDefault: () => ({ id: "summary", type: "summary", title: "O mnie", content: "" } as SummarySectionBlock),
  },
  {
    id: "skills",
    type: "skills",
    title: "Umiejętności",
    createDefault: () => ({ id: "skills", type: "skills", title: "Umiejętności", items: [] } as SkillsSectionBlock),
  },
  {
    id: "experience",
    type: "experience",
    title: "Doświadczenie zawodowe",
    createDefault: () => ({ id: "experience", type: "experience", title: "Doświadczenie zawodowe", items: [] } as ExperienceSectionBlock),
  },
  {
    id: "projects",
    type: "projects",
    title: "Projekty",
    createDefault: () => ({ id: "projects", type: "projects", title: "Projekty", items: [] } as ProjectsSectionBlock),
  },
  {
    id: "education",
    type: "education",
    title: "Edukacja",
    createDefault: () => ({ id: "education", type: "education", title: "Edukacja", items: [] } as EducationSectionBlock),
  },
  {
    id: "certificates",
    type: "certificates",
    title: "Certyfikaty",
    createDefault: () => ({ id: "certificates", type: "certificates", title: "Certyfikaty", items: [] } as CertificatesSectionBlock),
  },
  {
    id: "languages",
    type: "languages",
    title: "Znajomość języków",
    createDefault: () => ({ id: "languages", type: "languages", title: "Znajomość języków", items: [] } as LanguagesSectionBlock),
  },
  {
    id: "trainings",
    type: "trainings",
    title: "Szkolenia",
    createDefault: () => ({ id: "trainings", type: "trainings", title: "Szkolenia", items: [] } as TrainingsSectionBlock),
  },
  {
    id: "achievements",
    type: "achievements",
    title: "Osiągnięcia",
    createDefault: () => ({ id: "achievements", type: "achievements", title: "Osiągnięcia", items: [] } as AchievementsSectionBlock),
  },
  {
    id: "interests",
    type: "interests",
    title: "Zainteresowania",
    createDefault: () => ({ id: "interests", type: "interests", title: "Zainteresowania", items: [], content: "" } as InterestsSectionBlock),
  },
  {
    id: "clause",
    type: "clause",
    title: "Klauzula RODO",
    createDefault: () => ({ id: "clause", type: "clause", title: "Klauzula RODO", content: "" } as ClauseSectionBlock),
  },
];

const STANDARD_SECTION_TYPES = [
  "summary",
  "skills",
  "experience",
  "projects",
  "education",
  "certificates",
  "languages",
  "trainings",
  "achievements",
  "interests",
  "clause",
  "pagebreak",
];

const DEFAULT_SECTION_MODES: SectionDefaultConfig[] = [
  { id: "summary", mode: "ai" },
  { id: "skills", mode: "ai" },
  { id: "experience", mode: "ai" },
  { id: "projects", mode: "ai" },
  { id: "education", mode: "raw" },
  { id: "certificates", mode: "raw" },
  { id: "languages", mode: "raw" },
  { id: "trainings", mode: "raw" },
  { id: "achievements", mode: "ai" },
  { id: "interests", mode: "raw" },
  { id: "clause", mode: "ai" },
];

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeDefaultSections(rawDefSecs: unknown): SectionDefaultConfig[] {
  if (Array.isArray(rawDefSecs) && rawDefSecs.length > 0) {
    return rawDefSecs.map((item: unknown) => {
      if (typeof item === "string") {
        return { id: item, mode: "ai" as SectionGenerationMode };
      }
      const obj = item as { id: string; mode?: SectionGenerationMode };
      return { id: obj.id, mode: (obj.mode || "ai") as SectionGenerationMode };
    });
  }
  return cloneData(DEFAULT_SECTION_MODES);
}

function sanitizeSection(sec: CandidateSectionBlock): CandidateSectionBlock {
  if (sec.type === "experience") {
    const expSec = sec as ExperienceSectionBlock;
    return {
      ...expSec,
      items: (expSec.items || []).map((item) => ({
        ...item,
        highlights: (item.highlights || [])
          .map((l) => l.trim())
          .filter((l) => l.length > 0),
      })),
    };
  }
  if (
    sec.type === "custom" ||
    (!STANDARD_SECTION_TYPES.includes(sec.type) && sec.type !== "pagebreak")
  ) {
    const customSec = sec as CustomSectionBlock;
    return {
      ...customSec,
      items: (customSec.items || [])
        .map((i) => i.trim())
        .filter((i) => i.length > 0),
    };
  }
  return sec;
}

function sanitizeSections(secs: CandidateSectionBlock[]): CandidateSectionBlock[] {
  return secs.map(sanitizeSection);
}

export const ensureStandardSections = (secs: CandidateSectionBlock[]): CandidateSectionBlock[] => {
  const result: CandidateSectionBlock[] = [...secs];
  for (const std of STANDARD_SECTION_DEFAULTS) {
    const exists = result.some((s) => s.id === std.id || s.type === std.type);
    if (!exists) {
      result.push(std.createDefault());
    }
  }
  return result;
};

export const KnowledgeBaseEditor: React.FC = () => {
  const [profile, setProfile] = useState<CandidateProfileRead | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isUninitializedProfile, setIsUninitializedProfile] = useState(false);

  // Per-section saving and success states
  // Keys: "all", "contact", sectionId (e.g. "summary", "skills", custom ids...)
  const [savingSections, setSavingSections] = useState<Record<string, boolean>>({});
  const [successSections, setSuccessSections] = useState<Record<string, boolean>>({});
  const [sectionErrors, setSectionErrors] = useState<Record<string, string>>({});

  // Original saved state snapshots for dirty-checking
  const [initialFullName, setInitialFullName] = useState("");
  const [initialContactInfo, setInitialContactInfo] = useState<CandidateContactInfo>({});
  const [initialDefaultSections, setInitialDefaultSections] = useState<SectionDefaultConfig[]>([]);
  const [initialSections, setInitialSections] = useState<CandidateSectionBlock[]>([]);

  // Current Form State
  const [fullName, setFullName] = useState("");
  const [contactInfo, setContactInfo] = useState<CandidateContactInfo>({});
  const [defaultSections, setDefaultSections] = useState<SectionDefaultConfig[]>(
    cloneData(DEFAULT_SECTION_MODES)
  );
  const [sections, setSections] = useState<CandidateSectionBlock[]>([]);

  // Skills interactive management states
  const [newSkillInputs, setNewSkillInputs] = useState<Record<number, string>>({});
  const [skillDuplicateNotice, setSkillDuplicateNotice] = useState<Record<number, string>>({});
  const [editingSkill, setEditingSkill] = useState<{
    catIndex: number;
    skillIndex: number;
    value: string;
  } | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<{
    index: number;
    name: string;
  } | null>(null);

  // Custom section deletion modal state
  const [sectionToDelete, setSectionToDelete] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [isDeletingSection, setIsDeletingSection] = useState(false);
  const [deleteSectionError, setDeleteSectionError] = useState<string | null>(null);

  // Raw text states for comma-separated inputs (projects, interests)
  const [projectTechsRaw, setProjectTechsRaw] = useState<Record<number, string>>({});
  const [interestTagsRaw, setInterestTagsRaw] = useState<string>("");

  // Reset confirmation modal & AI modal state
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [isAIModalOpen, setIsAIModalOpen] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const scheduleTimeout = useCallback((fn: () => void, delayMs: number) => {
    const timerId = setTimeout(() => {
      timersRef.current.delete(timerId);
      fn();
    }, delayMs);
    timersRef.current.add(timerId);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timerId) => clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const syncProjectTechsRaw = useCallback((pSec: ProjectsSectionBlock | undefined) => {
    if (pSec?.items) {
      const rawPMap: Record<number, string> = {};
      pSec.items.forEach((proj, idx) => {
        rawPMap[idx] = (proj.technologies || []).join(", ");
      });
      setProjectTechsRaw(rawPMap);
    } else {
      setProjectTechsRaw({});
    }
  }, []);

  const syncInterestTagsRaw = useCallback((iSec: InterestsSectionBlock | undefined) => {
    if (iSec?.items && Array.isArray(iSec.items)) {
      setInterestTagsRaw(iSec.items.join(", "));
    } else {
      setInterestTagsRaw("");
    }
  }, []);

  const applyProfileData = useCallback(
    (data: CandidateProfileRead) => {
      setProfile(data);
      setLoadError(null);
      setIsUninitializedProfile(false);
      setSectionErrors({});

      const fName = data.full_name || "";
      const cInfo = data.contact_info || {};
      const secs = ensureStandardSections(data.sections || []);
      const defSecs = normalizeDefaultSections(data.default_sections);

      setFullName(fName);
      setContactInfo(cInfo);
      setDefaultSections(defSecs);
      setSections(secs);

      syncProjectTechsRaw(
        secs.find((s) => s.type === "projects") as ProjectsSectionBlock | undefined
      );
      syncInterestTagsRaw(
        secs.find((s) => s.type === "interests") as InterestsSectionBlock | undefined
      );

      setInitialFullName(fName);
      setInitialContactInfo(cloneData(cInfo));
      setInitialDefaultSections(cloneData(defSecs));
      setInitialSections(cloneData(secs));
    },
    [syncInterestTagsRaw, syncProjectTechsRaw]
  );

  const handleResetConfirm = async () => {
    try {
      setIsResetting(true);
      setResetError(null);
      const updated = await api.candidate.resetDefault();
      applyProfileData(updated);
      setIsResetModalOpen(false);
      setFeedbackMessage("Przywrócono domyślne dane testowe kandydata (Jan Kowalski).");
      scheduleTimeout(() => setFeedbackMessage(null), 5000);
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
    setFeedbackMessage("Pomyślnie zaktualizowano bazę wiedzy przy użyciu AI!");
    scheduleTimeout(() => setFeedbackMessage(null), 5000);
  };

  const fetchProfile = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const data = await api.candidate.get();
      applyProfileData(data);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 404) {
        setIsUninitializedProfile(true);
        const fName = "Jan Kowalski";
        const cInfo: CandidateContactInfo = {
          email: "jan.kowalski@example.com",
          phone: "+48 123 456 789",
          location: "Warszawa, Polska",
        };
        const defSecs = cloneData(DEFAULT_SECTION_MODES);
        const rawSecs: CandidateSectionBlock[] = [
          {
            id: "summary",
            type: "summary",
            title: "O mnie",
            content: "Doświadczony inżynier oprogramowania zorientowany na wyniki.",
          },
          {
            id: "skills",
            type: "skills",
            title: "Umiejętności",
            items: [
              { category: "Języki i Technologie", skills: ["TypeScript", "Python", "Go"] },
              { category: "Frameworki", skills: ["React", "FastAPI", "Tailwind CSS"] },
            ],
          },
          {
            id: "experience",
            type: "experience",
            title: "Doświadczenie zawodowe",
            items: [
              {
                position: "Senior Software Engineer",
                company: "Tech Corp",
                location: "Warszawa (Hybrydowo)",
                start_date: "2021",
                end_date: "present",
                highlights: [
                  "Projektowanie skalowalnych mikrousług w chmurze AWS",
                  "Optymalizacja wydajności bazy danych PostgreSQL",
                ],
              },
            ],
          },
          {
            id: "projects",
            type: "projects",
            title: "Projekty",
            items: [
              {
                name: "KandidFlow",
                role: "Główny Architekt",
                url: "https://github.com/example/kandid-flow",
                start_date: "2024",
                end_date: "present",
                description: "Autonomiczna platforma do zarządzania procesem rekrutacji IT.",
                technologies: ["React", "TypeScript", "FastAPI", "PostgreSQL"],
              },
            ],
          },
          {
            id: "education",
            type: "education",
            title: "Edukacja",
            items: [
              {
                institution: "Politechnika Warszawska",
                degree: "Magister Inżynier",
                field_of_study: "Informatyka",
                start_date: "2015",
                end_date: "2020",
              },
            ],
          },
          {
            id: "clause",
            type: "clause",
            title: "Klauzula RODO",
            content:
              "Wyrażam zgodę na przetwarzanie moich danych osobowych dla potrzeb niezbędnych do realizacji procesu rekrutacji zgodnie z RODO.",
          },
        ];
        const secs = ensureStandardSections(rawSecs);

        setFullName(fName);
        setContactInfo(cInfo);
        setDefaultSections(defSecs);
        setSections(secs);

        setProjectTechsRaw({
          0: "React, TypeScript, FastAPI, PostgreSQL",
        });
        setInterestTagsRaw("");

        setInitialFullName(fName);
        setInitialContactInfo(cloneData(cInfo));
        setInitialDefaultSections(cloneData(defSecs));
        setInitialSections(cloneData(secs));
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
    fetchProfile();
  }, [fetchProfile]);

  // True per-section or full-profile save
  const saveProfileData = async (sectionKey: string) => {
    setSectionErrors((prev) => {
      const next = { ...prev };
      delete next[sectionKey];
      if (sectionKey === "all") {
        delete next.contact;
      }
      return next;
    });

    const trimmedName = fullName.trim();

    if (sectionKey === "all" || sectionKey === "contact") {
      if (!trimmedName) {
        setSectionErrors((prev) => ({
          ...prev,
          [sectionKey]: "Imię i nazwisko nie może być puste.",
          ...(sectionKey === "all"
            ? { contact: "Imię i nazwisko nie może być puste." }
            : {}),
        }));
        return;
      }
    }

    try {
      setSavingSections((prev) => ({ ...prev, [sectionKey]: true }));

      if (sectionKey === "all") {
        const sanitizedAll = sanitizeSections(sections);
        const payload: CandidateProfileUpdate = {
          full_name: trimmedName,
          contact_info: contactInfo,
          default_sections: defaultSections,
          sections: sanitizedAll,
        };
        const updated = await api.candidate.update(payload);
        applyProfileData(updated);
      } else if (sectionKey === "contact") {
        const payload: CandidateProfileUpdate = {
          full_name: trimmedName,
          contact_info: contactInfo,
          default_sections: defaultSections,
          sections: sanitizeSections(initialSections),
        };
        const updated = await api.candidate.update(payload);
        setProfile(updated);
        setIsUninitializedProfile(false);

        const nextName = updated.full_name || "";
        const nextContact = updated.contact_info || {};
        const nextDefaults = normalizeDefaultSections(updated.default_sections);

        setFullName(nextName);
        setContactInfo(nextContact);
        setDefaultSections(nextDefaults);

        setInitialFullName(nextName);
        setInitialContactInfo(cloneData(nextContact));
        setInitialDefaultSections(cloneData(nextDefaults));
      } else {
        const currentSec = sections.find((s) => s.id === sectionKey);
        if (!currentSec) return;

        const effectiveName = initialFullName.trim() || trimmedName;
        if (!effectiveName) {
          setSectionErrors((prev) => ({
            ...prev,
            [sectionKey]: "Najpierw uzupełnij imię i nazwisko w danych kontaktowych.",
          }));
          return;
        }

        const sanitizedCurrent = sanitizeSection(currentSec);
        const sanitizedInitial = sanitizeSections(initialSections);
        const existsInInitial = sanitizedInitial.some((s) => s.id === sectionKey);
        const mergedSections = existsInInitial
          ? sanitizedInitial.map((s) => (s.id === sectionKey ? sanitizedCurrent : s))
          : [...sanitizedInitial, sanitizedCurrent];

        const payload: CandidateProfileUpdate = {
          full_name: effectiveName,
          contact_info: initialContactInfo,
          default_sections: initialDefaultSections,
          sections: mergedSections,
        };

        const updated = await api.candidate.update(payload);
        setProfile(updated);
        setIsUninitializedProfile(false);

        const ensuredUpdated = ensureStandardSections(updated.sections || []);
        const savedSec =
          ensuredUpdated.find((s) => s.id === sectionKey) || sanitizedCurrent;

        setInitialSections((prev) => {
          const exists = prev.some((s) => s.id === sectionKey);
          const clonedSaved = cloneData(savedSec);
          return exists
            ? prev.map((s) => (s.id === sectionKey ? clonedSaved : s))
            : [...prev, clonedSaved];
        });

        setSections((prev) =>
          prev.map((s) => (s.id === sectionKey ? cloneData(savedSec) : s))
        );

        if (savedSec.type === "projects") {
          syncProjectTechsRaw(savedSec as ProjectsSectionBlock);
        } else if (savedSec.type === "interests") {
          syncInterestTagsRaw(savedSec as InterestsSectionBlock);
        }
      }

      setSuccessSections((prev) => ({ ...prev, [sectionKey]: true }));
      scheduleTimeout(() => {
        setSuccessSections((prev) => ({ ...prev, [sectionKey]: false }));
      }, 3000);
    } catch (err: unknown) {
      setSectionErrors((prev) => ({
        ...prev,
        [sectionKey]:
          err instanceof ApiError
            ? err.detail
            : "Nie udało się zapisać zmian sekcji.",
      }));
    } finally {
      setSavingSections((prev) => ({ ...prev, [sectionKey]: false }));
    }
  };

  // Dirty check functions
  const isContactDirty =
    fullName !== initialFullName ||
    JSON.stringify(contactInfo) !== JSON.stringify(initialContactInfo);

  const isDefaultsDirty =
    JSON.stringify(defaultSections) !== JSON.stringify(initialDefaultSections);

  const isSectionDirty = (secId: string) => {
    const current = sections.find((s) => s.id === secId);
    const initial = initialSections.find((s) => s.id === secId);
    if (!current && !initial) return false;
    if (!current || !initial) return true;
    return (
      JSON.stringify(sanitizeSection(current)) !==
      JSON.stringify(sanitizeSection(initial))
    );
  };

  const isAnyDirty =
    isContactDirty ||
    isDefaultsDirty ||
    JSON.stringify(sanitizeSections(sections)) !==
      JSON.stringify(sanitizeSections(initialSections));

  useEffect(() => {
    if (!isAnyDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isAnyDirty]);

  const handleSaveAll = async () => {
    await saveProfileData("all");
  };

  const getSectionDefaultMode = (secId: string): SectionGenerationMode => {
    const found = defaultSections.find((ds) => ds.id === secId);
    if (found) return found.mode;
    if (["summary", "skills", "experience", "projects", "achievements", "clause"].includes(secId)) {
      return "ai";
    }
    return "raw";
  };

  const handleSetDefaultSectionMode = (secId: string, mode: SectionGenerationMode) => {
    setDefaultSections((prev) => {
      const existing = prev.find((ds) => ds.id === secId);
      if (existing) {
        return prev.map((ds) => (ds.id === secId ? { ...ds, mode } : ds));
      }
      return [...prev, { id: secId, mode }];
    });
  };

  // Section title modifier (generic for any section)
  const updateSectionTitle = (secId: string, newTitle: string) => {
    setSections((prev) =>
      prev.map((s) => (s.id === secId ? { ...s, title: newTitle } : s))
    );
  };

  // Block Modifiers
  const updateSummaryContent = (content: string) => {
    setSections((prev) =>
      prev.map((s) =>
        s.id === "summary" || s.type === "summary" ? { ...s, content } : s
      )
    );
  };

  const updateClauseContent = (content: string) => {
    setSections((prev) =>
      prev.map((s) =>
        s.id === "clause" || s.type === "clause" ? { ...s, content } : s
      )
    );
  };

  // Skills
  const addSkillCategory = () => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "skills") {
          const s = sec as SkillsSectionBlock;
          const nextItems = [...s.items, { category: "Nowa kategoria", skills: [] }];
          return {
            ...s,
            items: nextItems,
          };
        }
        return sec;
      })
    );
  };

  const removeSkillCategory = (catIndex: number) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "skills") {
          const s = sec as SkillsSectionBlock;
          const items = s.items.filter((_, idx) => idx !== catIndex);
          return {
            ...s,
            items,
          };
        }
        return sec;
      })
    );

    setNewSkillInputs((prev) => {
      const next: Record<number, string> = {};
      Object.entries(prev).forEach(([key, val]) => {
        const numKey = Number(key);
        if (numKey < catIndex) {
          next[numKey] = val;
        } else if (numKey > catIndex) {
          next[numKey - 1] = val;
        }
      });
      return next;
    });

    setSkillDuplicateNotice((prev) => {
      const next: Record<number, string> = {};
      Object.entries(prev).forEach(([key, val]) => {
        const numKey = Number(key);
        if (numKey < catIndex) {
          next[numKey] = val;
        } else if (numKey > catIndex) {
          next[numKey - 1] = val;
        }
      });
      return next;
    });

    setEditingSkill((prev) => {
      if (!prev) return null;
      if (prev.catIndex === catIndex) return null;
      if (prev.catIndex > catIndex) {
        return { ...prev, catIndex: prev.catIndex - 1 };
      }
      return prev;
    });
  };

  const updateSkillCategoryTitle = (catIndex: number, newCategoryName: string) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "skills") {
          const s = sec as SkillsSectionBlock;
          const items = [...s.items];
          items[catIndex] = { ...items[catIndex], category: newCategoryName };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const addSkillToCategory = (catIndex: number, skillName: string): boolean => {
    const trimmed = skillName.trim();
    if (!trimmed) return false;

    const currentSkillsSec = sections.find((sec) => sec.type === "skills") as
      | SkillsSectionBlock
      | undefined;
    const currentCat = currentSkillsSec?.items[catIndex];
    if (
      currentCat?.skills?.some(
        (existing) => existing.trim().toLowerCase() === trimmed.toLowerCase()
      )
    ) {
      setSkillDuplicateNotice((prev) => ({
        ...prev,
        [catIndex]: `Umiejętność „${trimmed}” znajduje się już w tej kategorii.`,
      }));
      return false;
    }

    setSkillDuplicateNotice((prev) => {
      const next = { ...prev };
      delete next[catIndex];
      return next;
    });

    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "skills") {
          const s = sec as SkillsSectionBlock;
          const items = [...s.items];
          const cat = items[catIndex];
          if (!cat) return sec;
          if (
            (cat.skills || []).some(
              (existing) => existing.trim().toLowerCase() === trimmed.toLowerCase()
            )
          ) {
            return sec;
          }
          items[catIndex] = {
            ...cat,
            skills: [...(cat.skills || []), trimmed],
          };
          return { ...s, items };
        }
        return sec;
      })
    );
    return true;
  };

  const removeSkillFromCategory = (catIndex: number, skillIndex: number) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "skills") {
          const s = sec as SkillsSectionBlock;
          const items = [...s.items];
          const cat = items[catIndex];
          if (!cat) return sec;
          items[catIndex] = {
            ...cat,
            skills: (cat.skills || []).filter((_, idx) => idx !== skillIndex),
          };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const updateSkillInCategory = (catIndex: number, skillIndex: number, newValue: string) => {
    const trimmed = newValue.trim();
    if (!trimmed) return;
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "skills") {
          const s = sec as SkillsSectionBlock;
          const items = [...s.items];
          const cat = items[catIndex];
          if (!cat) return sec;
          const skills = [...(cat.skills || [])];
          skills[skillIndex] = trimmed;
          items[catIndex] = { ...cat, skills };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  // Experience
  const addExperienceItem = () => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "experience") {
          const s = sec as ExperienceSectionBlock;
          return {
            ...s,
            items: [
              ...s.items,
              {
                position: "Stanowisko",
                company: "Nazwa Firmy",
                location: "Warszawa",
                start_date: "2023",
                end_date: "present",
                highlights: ["Główny zakres obowiązków i osiągnięcia"],
              },
            ],
          };
        }
        return sec;
      })
    );
  };

  const updateExperienceItem = (
    index: number,
    field: keyof ExperienceItem,
    value: unknown
  ) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "experience") {
          const s = sec as ExperienceSectionBlock;
          const items = [...s.items];
          items[index] = { ...items[index], [field]: value };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const removeExperienceItem = (index: number) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "experience") {
          const s = sec as ExperienceSectionBlock;
          return {
            ...s,
            items: s.items.filter((_, idx) => idx !== index),
          };
        }
        return sec;
      })
    );
  };

  // Projects
  const addProjectItem = () => {
    const currentProjectsSec = sections.find((sec) => sec.type === "projects") as
      | ProjectsSectionBlock
      | undefined;
    const newIdx = currentProjectsSec ? currentProjectsSec.items.length : 0;

    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "projects") {
          const s = sec as ProjectsSectionBlock;
          const nextItems = [
            ...s.items,
            {
              name: "Nazwa Projektu",
              role: "Rola",
              url: "",
              start_date: "2024",
              end_date: "present",
              description: "Opis architektury i celu projektu",
              technologies: ["React", "TypeScript"],
            },
          ];
          return {
            ...s,
            items: nextItems,
          };
        }
        return sec;
      })
    );

    setProjectTechsRaw((prev) => ({ ...prev, [newIdx]: "React, TypeScript" }));
  };

  const updateProjectItem = (
    index: number,
    field: keyof ProjectItem,
    value: unknown
  ) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "projects") {
          const s = sec as ProjectsSectionBlock;
          const items = [...s.items];
          items[index] = { ...items[index], [field]: value };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const handleProjectTechsChange = (index: number, rawValue: string) => {
    setProjectTechsRaw((prev) => ({ ...prev, [index]: rawValue }));

    const technologies = rawValue
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "projects") {
          const s = sec as ProjectsSectionBlock;
          const items = [...s.items];
          items[index] = { ...items[index], technologies };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const removeProjectItem = (index: number) => {
    const currentProjectsSec = sections.find((sec) => sec.type === "projects") as
      | ProjectsSectionBlock
      | undefined;
    if (currentProjectsSec) {
      const remaining = currentProjectsSec.items.filter((_, idx) => idx !== index);
      const nextRaw: Record<number, string> = {};
      remaining.forEach((proj, idx) => {
        nextRaw[idx] = (proj.technologies || []).join(", ");
      });
      setProjectTechsRaw(nextRaw);
    }

    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "projects") {
          const s = sec as ProjectsSectionBlock;
          return {
            ...s,
            items: s.items.filter((_, idx) => idx !== index),
          };
        }
        return sec;
      })
    );
  };

  // Education
  const addEducationItem = () => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "education") {
          const s = sec as EducationSectionBlock;
          return {
            ...s,
            items: [
              ...s.items,
              {
                institution: "Uczelnia / Szkoła",
                degree: "Inżynier / Magister",
                field_of_study: "Informatyka",
                start_date: "2018",
                end_date: "2022",
              },
            ],
          };
        }
        return sec;
      })
    );
  };

  const updateEducationItem = (
    index: number,
    field: keyof EducationItem,
    value: string
  ) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "education") {
          const s = sec as EducationSectionBlock;
          const items = [...s.items];
          items[index] = { ...items[index], [field]: value };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const removeEducationItem = (index: number) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "education") {
          const s = sec as EducationSectionBlock;
          return {
            ...s,
            items: s.items.filter((_, idx) => idx !== index),
          };
        }
        return sec;
      })
    );
  };

  // Certificates
  const addCertificateItem = () => {
    setSections((prev) => {
      const hasCerts = prev.some((s) => s.type === "certificates");
      if (!hasCerts) {
        return [
          ...prev,
          {
            id: "certificates",
            type: "certificates",
            title: "Certyfikaty",
            items: [
              {
                name: "Nowy certyfikat",
                issuer: "Wydawca",
                issue_date: "2024",
              },
            ],
          } as CertificatesSectionBlock,
        ];
      }
      return prev.map((sec) => {
        if (sec.type === "certificates") {
          const s = sec as CertificatesSectionBlock;
          return {
            ...s,
            items: [
              ...s.items,
              {
                name: "Nowy certyfikat",
                issuer: "Wydawca",
                issue_date: "2024",
              },
            ],
          };
        }
        return sec;
      });
    });
  };

  const updateCertificateItem = (
    index: number,
    field: keyof CertificateItem,
    value: string
  ) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "certificates") {
          const s = sec as CertificatesSectionBlock;
          const items = [...s.items];
          items[index] = { ...items[index], [field]: value };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const removeCertificateItem = (index: number) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "certificates") {
          const s = sec as CertificatesSectionBlock;
          return {
            ...s,
            items: s.items.filter((_, idx) => idx !== index),
          };
        }
        return sec;
      })
    );
  };

  // Languages Handlers
  const addLanguageItem = () => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "languages") {
          const s = sec as LanguagesSectionBlock;
          return {
            ...s,
            items: [
              ...(s.items || []),
              {
                name: "Nowy język",
                level: "B2",
              },
            ],
          };
        }
        return sec;
      })
    );
  };

  const updateLanguageItem = (
    index: number,
    field: keyof LanguageItem,
    value: string
  ) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "languages") {
          const s = sec as LanguagesSectionBlock;
          const items = [...(s.items || [])];
          items[index] = { ...items[index], [field]: value };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const removeLanguageItem = (index: number) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "languages") {
          const s = sec as LanguagesSectionBlock;
          return {
            ...s,
            items: (s.items || []).filter((_, idx) => idx !== index),
          };
        }
        return sec;
      })
    );
  };

  // Trainings Handlers
  const addTrainingItem = () => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "trainings") {
          const s = sec as TrainingsSectionBlock;
          return {
            ...s,
            items: [
              ...(s.items || []),
              {
                name: "Nowe szkolenie",
                organizer: "Organizator",
                date: "2024",
                description: "",
              },
            ],
          };
        }
        return sec;
      })
    );
  };

  const updateTrainingItem = (
    index: number,
    field: keyof TrainingItem,
    value: string
  ) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "trainings") {
          const s = sec as TrainingsSectionBlock;
          const items = [...(s.items || [])];
          items[index] = { ...items[index], [field]: value };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const removeTrainingItem = (index: number) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "trainings") {
          const s = sec as TrainingsSectionBlock;
          return {
            ...s,
            items: (s.items || []).filter((_, idx) => idx !== index),
          };
        }
        return sec;
      })
    );
  };

  // Achievements Handlers
  const addAchievementItem = () => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "achievements") {
          const s = sec as AchievementsSectionBlock;
          return {
            ...s,
            items: [
              ...(s.items || []),
              {
                title: "Nowe osiągnięcie",
                issuer: "Instytucja / Konkurs",
                date: "2024",
                description: "",
              },
            ],
          };
        }
        return sec;
      })
    );
  };

  const updateAchievementItem = (
    index: number,
    field: keyof AchievementItem,
    value: string
  ) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "achievements") {
          const s = sec as AchievementsSectionBlock;
          const items = [...(s.items || [])];
          items[index] = { ...items[index], [field]: value };
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const removeAchievementItem = (index: number) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "achievements") {
          const s = sec as AchievementsSectionBlock;
          return {
            ...s,
            items: (s.items || []).filter((_, idx) => idx !== index),
          };
        }
        return sec;
      })
    );
  };

  // Interests Handlers
  const handleInterestsTagsChange = (rawValue: string) => {
    setInterestTagsRaw(rawValue);
    const items = rawValue
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "interests") {
          const s = sec as InterestsSectionBlock;
          return { ...s, items };
        }
        return sec;
      })
    );
  };

  const updateInterestsContent = (content: string) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.type === "interests") {
          const s = sec as InterestsSectionBlock;
          return { ...s, content };
        }
        return sec;
      })
    );
  };

  // Custom Sections Handler
  const addCustomSection = () => {
    const newId = `custom_${Date.now()}`;
    const newSec: CustomSectionBlock = {
      id: newId,
      type: "custom",
      title: "Własna sekcja",
      content: "",
      items: [],
    };
    setSections((prev) => [...prev, newSec]);
  };

  const requestRemoveSection = (secId: string, secTitle: string) => {
    setDeleteSectionError(null);
    setSectionToDelete({ id: secId, title: secTitle || "Własna sekcja" });
  };

  const handleConfirmDeleteSection = async () => {
    if (!sectionToDelete) return;
    const secId = sectionToDelete.id;
    const isPersisted =
      profile !== null &&
      (initialSections.some((s) => s.id === secId) ||
        initialDefaultSections.some((ds) => ds.id === secId));

    if (!isPersisted) {
      setSections((prev) => prev.filter((s) => s.id !== secId));
      setDefaultSections((prev) => prev.filter((ds) => ds.id !== secId));
      setSectionToDelete(null);
      return;
    }

    const effectiveName = initialFullName.trim() || fullName.trim();
    if (!effectiveName) {
      setDeleteSectionError(
        "Nie można zapisać usunięcia sekcji, ponieważ pole Imię i nazwisko jest puste."
      );
      return;
    }

    try {
      setIsDeletingSection(true);
      setDeleteSectionError(null);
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
      setInitialDefaultSections((prev) => prev.filter((ds) => ds.id !== secId));
      setSectionToDelete(null);
      setFeedbackMessage(`Usunięto sekcję „${sectionToDelete.title}”.`);
      scheduleTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err: unknown) {
      setDeleteSectionError(
        err instanceof ApiError
          ? err.detail
          : "Nie udało się usunąć sekcji z bazy wiedzy."
      );
    } finally {
      setIsDeletingSection(false);
    }
  };

  const updateCustomSectionContent = (secId: string, content: string) => {
    setSections((prev) =>
      prev.map((s) => (s.id === secId ? { ...s, content } : s))
    );
  };

  const updateCustomSectionItems = (secId: string, itemsText: string) => {
    const items = itemsText.split("\n");
    setSections((prev) =>
      prev.map((s) => (s.id === secId ? { ...s, items } : s))
    );
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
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
            <Button type="button" variant="primary" onClick={fetchProfile} className="gap-2">
              <RefreshCw className="h-4 w-4" />
              Spróbuj ponownie
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Pre-categorize standard sections
  const summarySection = (sections.find((s) => s.id === "summary" || s.type === "summary") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "summary")!.createDefault()) as SummarySectionBlock;
  const skillsSection = (sections.find((s) => s.type === "skills" || s.id === "skills") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "skills")!.createDefault()) as SkillsSectionBlock;
  const expSection = (sections.find((s) => s.type === "experience" || s.id === "experience") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "experience")!.createDefault()) as ExperienceSectionBlock;
  const projectsSection = (sections.find((s) => s.type === "projects" || s.id === "projects") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "projects")!.createDefault()) as ProjectsSectionBlock;
  const eduSection = (sections.find((s) => s.type === "education" || s.id === "education") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "education")!.createDefault()) as EducationSectionBlock;
  const certsSection = (sections.find((s) => s.type === "certificates" || s.id === "certificates") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "certificates")!.createDefault()) as CertificatesSectionBlock;
  const languagesSection = (sections.find((s) => s.type === "languages" || s.id === "languages") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "languages")!.createDefault()) as LanguagesSectionBlock;
  const trainingsSection = (sections.find((s) => s.type === "trainings" || s.id === "trainings") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "trainings")!.createDefault()) as TrainingsSectionBlock;
  const achievementsSection = (sections.find((s) => s.type === "achievements" || s.id === "achievements") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "achievements")!.createDefault()) as AchievementsSectionBlock;
  const interestsSection = (sections.find((s) => s.type === "interests" || s.id === "interests") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "interests")!.createDefault()) as InterestsSectionBlock;
  const clauseSection = (sections.find((s) => s.type === "clause" || s.id === "clause") ||
    STANDARD_SECTION_DEFAULTS.find((s) => s.id === "clause")!.createDefault()) as ClauseSectionBlock;
  const customSections = sections.filter(
    (s) =>
      s.type !== "pagebreak" &&
      (s.type === "custom" || !STANDARD_SECTION_TYPES.includes(s.type))
  ) as CustomSectionBlock[];

  // Reusable Section Save Button Component
  const renderSectionSaveButton = (sectionKey: string, isDirty: boolean) => {
    const isSavingThis = !!savingSections[sectionKey];
    const isSuccessThis = !!successSections[sectionKey];
    const errorThis = sectionErrors[sectionKey];

    return (
      <div className="flex items-center gap-2 flex-wrap justify-end">
        {isSuccessThis && (
          <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 rounded-full border-2 border-emerald-200 dark:border-emerald-800">
            <Check className="h-3.5 w-3.5" />
            Zapisano
          </span>
        )}
        {errorThis && (
          <span className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-0.5 rounded-full border-2 border-rose-200 dark:border-rose-800">
            <AlertCircle className="h-3.5 w-3.5" />
            {errorThis}
          </span>
        )}
        <Button
          size="sm"
          variant={isDirty ? "primary" : "secondary"}
          onClick={() => saveProfileData(sectionKey)}
          disabled={!isDirty || isSavingThis}
          isLoading={isSavingThis}
          className="text-xs h-8 px-3.5 font-semibold rounded-xl shadow-none transition-all"
        >
          <Save className="h-3.5 w-3.5 mr-1.5" />
          Zapisz sekcję
        </Button>
      </div>
    );
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-16">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200 dark:border-neutral-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-neutral-100">
            Baza wiedzy o kandydacie
          </h1>
          <p className="text-sm text-slate-500 dark:text-neutral-400 mt-1">
            Główny zasób Twoich doświadczeń, umiejętności i projektów, z którego AI generuje i dopasowuje CV
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="destructive"
            onClick={() => {
              setResetError(null);
              setIsResetModalOpen(true);
            }}
            className="text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-xl shadow-none"
          >
            <RotateCcw className="h-4 w-4 mr-2" />
            Przywróć dane testowe
          </Button>

          <Button
            variant="outline"
            onClick={() => setIsAIModalOpen(true)}
            className="text-sm font-semibold border-2 border-indigo-600 text-indigo-600 hover:bg-indigo-50 dark:border-indigo-500 dark:text-indigo-400 dark:hover:bg-neutral-800 rounded-xl shadow-none"
          >
            <Sparkles className="h-4 w-4 mr-2 text-indigo-600 dark:text-indigo-400" />
            Uzupełnij za pomocą AI
          </Button>

          {successSections["all"] && (
            <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 rounded-full border-2 border-emerald-200 dark:border-emerald-800">
              <Check className="h-4 w-4" />
              Wszystko zapisane!
            </span>
          )}
          <Button
            variant={isAnyDirty ? "primary" : "secondary"}
            onClick={handleSaveAll}
            disabled={!isAnyDirty || !!savingSections["all"]}
            isLoading={!!savingSections["all"]}
            className="text-sm font-semibold rounded-xl shadow-none"
          >
            <Save className="h-4 w-4 mr-2" />
            Zapisz wszystkie zmiany
          </Button>
        </div>
      </div>

      {isUninitializedProfile && (
        <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200/80 p-4 text-sm text-indigo-900 dark:bg-indigo-950/40 dark:border-transparent dark:text-indigo-200 flex items-center gap-3">
          <AlertCircle className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span>
            Profil kandydata nie został jeszcze zapisany w bazie danych. Wypełnij swoje dane lub użyj funkcji{" "}
            <strong>Uzupełnij za pomocą AI</strong>, a następnie kliknij{" "}
            <strong>Zapisz wszystkie zmiany</strong>.
          </span>
        </div>
      )}

      {sectionErrors["all"] && (
        <div className="rounded-2xl bg-rose-50 border-2 border-rose-200/80 p-4 text-sm text-rose-800 dark:bg-rose-950/40 dark:border-rose-900/60 dark:text-rose-300 flex items-center gap-2.5 shadow-none">
          <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{sectionErrors["all"]}</span>
        </div>
      )}

      {feedbackMessage && (
        <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-200/80 p-4 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300 flex items-center justify-between shadow-none">
          <div className="flex items-center gap-2">
            <Check className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{feedbackMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="text-emerald-600 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-200 text-xs font-semibold ml-4 cursor-pointer"
          >
            Zamknij
          </button>
        </div>
      )}

      {/* Basic Contact Info Block */}
      <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
          <div className="flex items-center gap-2">
            <User className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <h3 className="font-semibold text-slate-900 dark:text-neutral-100">
              Dane kontaktowe i identyfikacja
            </h3>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Imię i nazwisko"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="np. Jan Kowalski"
            error={
              !fullName.trim() && (sectionErrors["contact"] || sectionErrors["all"])
                ? "Imię i nazwisko nie może być puste."
                : undefined
            }
            required
          />
          <Input
            label="Adres e-mail"
            type="email"
            value={contactInfo.email || ""}
            onChange={(e) =>
              setContactInfo({ ...contactInfo, email: e.target.value })
            }
            placeholder="np. jan.kowalski@example.com"
          />
          <Input
            label="Telefon kontaktowy"
            value={contactInfo.phone || ""}
            onChange={(e) =>
              setContactInfo({ ...contactInfo, phone: e.target.value })
            }
            placeholder="np. +48 123 456 789"
          />
          <Input
            label="Lokalizacja (Miasto, Kraj)"
            value={contactInfo.location || ""}
            onChange={(e) =>
              setContactInfo({ ...contactInfo, location: e.target.value })
            }
            placeholder="np. Warszawa, Polska"
          />
          <Input
            label="Profil GitHub (URL)"
            value={contactInfo.github || ""}
            onChange={(e) =>
              setContactInfo({ ...contactInfo, github: e.target.value })
            }
            placeholder="https://github.com/twoj-profil"
          />
          <Input
            label="Profil LinkedIn (URL)"
            value={contactInfo.linkedin || ""}
            onChange={(e) =>
              setContactInfo({ ...contactInfo, linkedin: e.target.value })
            }
            placeholder="https://linkedin.com/in/twoj-profil"
          />
          <div className="sm:col-span-2">
            <Input
              label="Strona www / Portfolio (URL)"
              value={contactInfo.portfolio || ""}
              onChange={(e) =>
                setContactInfo({ ...contactInfo, portfolio: e.target.value })
              }
              placeholder="https://twojeportfolio.dev"
            />
          </div>
        </div>

        {/* Default sections selector with 3-position toggle switch */}
        <div className="pt-4 border-t border-slate-100 dark:border-neutral-800 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
              Domyślne zachowanie sekcji przy generowaniu CV:
            </label>
            <span className="text-[11px] text-slate-400 dark:text-neutral-500">
              Konfiguracja domyślna dla każdej nowo tworzonej oferty pracy
            </span>
          </div>

          <div className="space-y-2.5">
            {[
              {
                id: "summary",
                label: "O mnie",
                description: "Podsumowanie profilu zawodowego, mocnych stron i celów",
                icon: User,
              },
              {
                id: "skills",
                label: "Umiejętności",
                description: "Kategorie technologii, języków i kompetencji twardych",
                icon: Cpu,
              },
              {
                id: "experience",
                label: "Doświadczenie zawodowe",
                description: "Historia zatrudnienia z punktami osiągnięć",
                icon: Briefcase,
              },
              {
                id: "projects",
                label: "Projekty",
                description: "Portfolio zrealizowanych projektów",
                icon: FolderGit2,
              },
              {
                id: "education",
                label: "Edukacja",
                description: "Uczelnie, stopnie naukowe oraz kierunki kształcenia",
                icon: GraduationCap,
              },
              {
                id: "certificates",
                label: "Certyfikaty",
                description: "Uprawnienia branżowe, licencje i akredytacje",
                icon: Award,
              },
              {
                id: "languages",
                label: "Znajomość języków",
                description: "Języki obce i ojczyste wraz z poziomami biegłości",
                icon: Languages,
              },
              {
                id: "trainings",
                label: "Szkolenia",
                description: "Kursy specjalistyczne, warsztaty i programy szkoleniowe",
                icon: BookOpen,
              },
              {
                id: "achievements",
                label: "Osiągnięcia",
                description: "Nagrody, wyróżnienia, hackathony i kluczowe sukcesy",
                icon: Trophy,
              },
              {
                id: "interests",
                label: "Zainteresowania",
                description: "Pasje, hobby i zainteresowania pozazawodowe",
                icon: Heart,
              },
              {
                id: "clause",
                label: "Klauzula RODO",
                description: "Zgoda na przetwarzanie danych pod danego pracodawcę",
                icon: FileText,
              },
              ...customSections.map((cs) => ({
                id: cs.id,
                label: cs.title || "Własna sekcja",
                description: "Niestandardowy blok wiedzy",
                icon: FileCode,
              })),
            ].map((sec) => {
              const IconComp = sec.icon;
              const currentMode = getSectionDefaultMode(sec.id);
              const isOff = currentMode === "off";
              const isRaw = currentMode === "raw";
              const isAi = currentMode === "ai";

              return (
                <div
                  key={sec.id}
                  className={`w-full flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-xl border transition-colors duration-150 gap-3 ${
                    isOff
                      ? "bg-slate-50/50 dark:bg-neutral-950/40 border-slate-200/60 dark:border-transparent opacity-60"
                      : isAi
                      ? "bg-indigo-50/30 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 shadow-none"
                      : "bg-white dark:bg-neutral-950/60 border border-slate-200/80 dark:border-transparent shadow-none"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`p-2 rounded-xl shrink-0 ${
                        isOff
                          ? "bg-slate-200 dark:bg-neutral-800 text-slate-400 dark:text-neutral-500"
                          : isAi
                          ? "bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400"
                          : "bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400"
                      }`}
                    >
                      <IconComp className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-sm font-semibold truncate ${
                            isOff
                              ? "text-slate-400 dark:text-neutral-500"
                              : "text-slate-900 dark:text-neutral-100"
                          }`}
                        >
                          {sec.label}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-neutral-400 truncate">
                        {sec.description}
                      </p>
                    </div>
                  </div>

                  {/* 3-Position Toggle Switch */}
                  <div className="inline-flex shrink-0 self-end sm:self-auto rounded-xl border border-slate-200 dark:border-transparent p-1 bg-slate-100 dark:bg-neutral-950 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => handleSetDefaultSectionMode(sec.id, "off")}
                      className={`px-2.5 py-1 rounded-lg transition-colors duration-150 select-none whitespace-nowrap font-semibold cursor-pointer ${
                        isOff
                          ? "bg-white dark:bg-neutral-800 text-slate-800 dark:text-neutral-100 shadow-none"
                          : "text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                      }`}
                    >
                      Nie umieszczaj
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetDefaultSectionMode(sec.id, "raw")}
                      className={`px-2.5 py-1 rounded-lg transition-colors duration-150 select-none whitespace-nowrap font-semibold cursor-pointer ${
                        isRaw
                          ? "bg-slate-900 text-white dark:bg-neutral-800 shadow-none"
                          : "text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                      }`}
                    >
                      Z bazy wiedzy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetDefaultSectionMode(sec.id, "ai")}
                      className={`px-2.5 py-1 rounded-lg transition-colors duration-150 flex items-center gap-1 select-none whitespace-nowrap font-semibold cursor-pointer ${
                        isAi
                          ? "bg-indigo-600 text-white shadow-none"
                          : "text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                      }`}
                    >
                      <Sparkles className="h-3 w-3 shrink-0" />
                      Generuj AI
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Save Action for Contact & Preferences */}
        <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex justify-end">
          {renderSectionSaveButton("contact", isContactDirty || isDefaultsDirty)}
        </div>
      </div>

      {/* O mnie (Summary) Section */}
      {summarySection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <User className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <input
                type="text"
                value={summarySection.title}
                onChange={(e) => updateSectionTitle("summary", e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(Summary)</span>
            </div>
          </div>
          <Textarea
            value={summarySection.content}
            onChange={(e) => updateSummaryContent(e.target.value)}
            placeholder="Napisz krótki biogram opisujący Twoje kluczowe kompetencje, lata doświadczenia i domenę..."
            rows={4}
          />

          {/* Bottom Save Action */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex justify-end">
            {renderSectionSaveButton("summary", isSectionDirty("summary"))}
          </div>
        </div>
      )}

      {/* Skills Section (Umiejętności twarde i miękkie) */}
      {skillsSection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <Code className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <input
                type="text"
                value={skillsSection.title}
                onChange={(e) => updateSectionTitle(skillsSection.id, e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(Skills)</span>
            </div>
          </div>

          <div className="space-y-4">
            {skillsSection.items.map((cat, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950/60 p-4 space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-1">
                    <Edit2 className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 shrink-0" />
                    <input
                      type="text"
                      value={cat.category}
                      onChange={(e) => updateSkillCategoryTitle(idx, e.target.value)}
                      placeholder="Nazwa kategorii (np. Umiejętności twarde, Miękkie, Chmura...)"
                      className="font-semibold text-sm text-slate-800 dark:text-neutral-200 bg-transparent border-b border-dashed border-slate-300 dark:border-neutral-700 hover:border-indigo-500 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5 w-full max-w-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCategoryToDelete({
                        index: idx,
                        name: cat.category || `Kategoria #${idx + 1}`,
                      })
                    }
                    className="text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 rounded transition-colors cursor-pointer"
                    title="Usuń całą kategorię"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="w-full sm:w-1/2 flex items-end gap-2">
                    <div className="flex-1">
                      <Input
                        label="Dodaj nową umiejętność"
                        value={newSkillInputs[idx] || ""}
                        onChange={(e) => {
                          setNewSkillInputs((prev) => ({ ...prev, [idx]: e.target.value }));
                          if (skillDuplicateNotice[idx]) {
                            setSkillDuplicateNotice((prev) => {
                              const next = { ...prev };
                              delete next[idx];
                              return next;
                            });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const val = (newSkillInputs[idx] || "").trim();
                            if (val && addSkillToCategory(idx, val)) {
                              setNewSkillInputs((prev) => ({ ...prev, [idx]: "" }));
                            }
                          }
                        }}
                        placeholder="Wpisz umiejętność i naciśnij Enter..."
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-9.5 px-3 shrink-0"
                      onClick={() => {
                        const val = (newSkillInputs[idx] || "").trim();
                        if (val && addSkillToCategory(idx, val)) {
                          setNewSkillInputs((prev) => ({ ...prev, [idx]: "" }));
                        }
                      }}
                      disabled={!(newSkillInputs[idx] || "").trim()}
                      title="Dodaj umiejętność"
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                  {skillDuplicateNotice[idx] && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                      {skillDuplicateNotice[idx]}
                    </p>
                  )}
                </div>

                {cat.skills && cat.skills.length > 0 ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {cat.skills.map((skill, sIdx) => {
                      const isEditing =
                        editingSkill?.catIndex === idx && editingSkill?.skillIndex === sIdx;

                      if (isEditing) {
                        return (
                          <div
                            key={sIdx}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-indigo-500 bg-white dark:bg-neutral-900 shadow-xs"
                          >
                            <input
                              type="text"
                              autoFocus
                              value={editingSkill.value}
                              onChange={(e) =>
                                setEditingSkill((prev) =>
                                  prev ? { ...prev, value: e.target.value } : null
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  const val = editingSkill.value.trim();
                                  if (val) {
                                    updateSkillInCategory(idx, sIdx, val);
                                  }
                                  setEditingSkill(null);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setEditingSkill(null);
                                }
                              }}
                              onBlur={() => {
                                const val = editingSkill.value.trim();
                                if (val) {
                                  updateSkillInCategory(idx, sIdx, val);
                                }
                                setEditingSkill(null);
                              }}
                              className="text-sm font-medium text-slate-800 dark:text-neutral-200 bg-transparent outline-none focus:outline-none w-32 sm:w-40"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                const val = editingSkill.value.trim();
                                if (val) {
                                  updateSkillInCategory(idx, sIdx, val);
                                }
                                setEditingSkill(null);
                              }}
                              className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 p-0.5 rounded"
                              title="Zatwierdź (Enter)"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => setEditingSkill(null)}
                              className="text-slate-400 hover:text-slate-600 dark:text-neutral-400 dark:hover:text-neutral-200 p-0.5 rounded"
                              title="Anuluj (Esc)"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={sIdx}
                          className="px-3 py-1.5 text-sm font-medium rounded-lg border shadow-xs bg-white dark:bg-neutral-900 border-slate-200 dark:border-transparent text-slate-800 dark:text-neutral-200 inline-flex items-center gap-2 hover:border-slate-300 dark:hover:bg-neutral-800/80 transition-colors"
                        >
                          <span
                            className="cursor-pointer select-none"
                            onDoubleClick={() =>
                              setEditingSkill({ catIndex: idx, skillIndex: sIdx, value: skill })
                            }
                            title="Kliknij dwukrotnie lub użyj ikony ołówka, aby edytować"
                          >
                            {skill}
                          </span>
                          <div className="flex items-center gap-1 ml-1 border-l border-slate-200 dark:border-neutral-700 pl-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingSkill({ catIndex: idx, skillIndex: sIdx, value: skill })
                              }
                              className="text-slate-400 hover:text-indigo-600 dark:text-neutral-500 dark:hover:text-indigo-400 p-0.5 rounded transition-colors cursor-pointer"
                              title="Edytuj umiejętność"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeSkillFromCategory(idx, sIdx)}
                              className="text-slate-400 hover:text-rose-600 dark:text-neutral-500 dark:hover:text-rose-400 p-0.5 rounded transition-colors cursor-pointer"
                              title="Usuń umiejętność"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 dark:text-neutral-500 italic py-1">
                    Brak umiejętności w tej kategorii. Wpisz nazwę w polu powyżej i naciśnij Enter.
                  </p>
                )}
              </div>
            ))}
          </div>

          {/* Bottom Actions for Skills: Add Category & Save Section */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={addSkillCategory} className="text-xs h-8">
              <Plus className="h-3.5 w-3.5 mr-1" />
              Dodaj kategorię
            </Button>
            {renderSectionSaveButton(skillsSection.id, isSectionDirty(skillsSection.id))}
          </div>
        </div>
      )}

      {/* Experience Section */}
      {expSection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <Briefcase className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <input
                type="text"
                value={expSection.title}
                onChange={(e) => updateSectionTitle(expSection.id, e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(Experience)</span>
            </div>
          </div>

          <div className="space-y-4">
            {expSection.items.map((exp, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950/60 p-4 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-slate-800 dark:text-neutral-200">
                    Pozycja #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeExperienceItem(idx)}
                    className="text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 cursor-pointer"
                    title="Usuń stanowisko"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Stanowisko / Rola"
                    value={exp.position}
                    onChange={(e) =>
                      updateExperienceItem(idx, "position", e.target.value)
                    }
                    required
                  />
                  <Input
                    label="Firma"
                    value={exp.company}
                    onChange={(e) =>
                      updateExperienceItem(idx, "company", e.target.value)
                    }
                    required
                  />
                  <Input
                    label="Lokalizacja / Tryb"
                    value={exp.location}
                    onChange={(e) =>
                      updateExperienceItem(idx, "location", e.target.value)
                    }
                    placeholder="np. Warszawa (Zdalnie)"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <DateInput
                      label="Data rozpoczęcia"
                      value={exp.start_date}
                      onChange={(val) =>
                        updateExperienceItem(idx, "start_date", val)
                      }
                      placeholder="YYYY, YYYY-MM lub data"
                    />
                    <DateInput
                      label="Data zakończenia"
                      value={exp.end_date}
                      onChange={(val) =>
                        updateExperienceItem(idx, "end_date", val)
                      }
                      placeholder="present, YYYY-MM lub data"
                    />
                  </div>
                </div>

                <Textarea
                  label="Osiągnięcia i zakres obowiązków (każdy punkt w nowej linii)"
                  value={exp.highlights.join("\n")}
                  onChange={(e) =>
                    updateExperienceItem(
                      idx,
                      "highlights",
                      e.target.value.split("\n")
                    )
                  }
                  rows={3}
                  placeholder="Wdrożenie klastra Kubernetes...&#10;Zwiększenie pokrycia testami o 40%..."
                />
              </div>
            ))}
          </div>

          {/* Bottom Actions for Experience: Add Position & Save Section */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={addExperienceItem} className="text-xs h-8">
              <Plus className="h-3.5 w-3.5 mr-1" />
              Dodaj stanowisko
            </Button>
            {renderSectionSaveButton(expSection.id, isSectionDirty(expSection.id))}
          </div>
        </div>
      )}

      {/* Projects Section */}
      {projectsSection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <Code className="h-5 w-5 text-purple-600 dark:text-purple-400 shrink-0" />
              <input
                type="text"
                value={projectsSection.title}
                onChange={(e) => updateSectionTitle(projectsSection.id, e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(Projects)</span>
            </div>
          </div>

          <div className="space-y-4">
            {projectsSection.items.map((proj, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950/60 p-4 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-slate-800 dark:text-neutral-200">
                    Projekt #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeProjectItem(idx)}
                    className="text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 cursor-pointer"
                    title="Usuń projekt"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <Input
                  label="Nazwa projektu"
                  value={proj.name}
                  onChange={(e) =>
                    updateProjectItem(idx, "name", e.target.value)
                  }
                  required
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Twoja rola"
                    value={proj.role}
                    onChange={(e) =>
                      updateProjectItem(idx, "role", e.target.value)
                    }
                  />
                  <Input
                    label="Link do repozytorium / demo"
                    value={proj.url}
                    onChange={(e) => updateProjectItem(idx, "url", e.target.value)}
                    placeholder="https://github.com/..."
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <DateInput
                    label="Data rozpoczęcia projektu"
                    value={proj.start_date}
                    onChange={(val) =>
                      updateProjectItem(idx, "start_date", val)
                    }
                    placeholder="YYYY, YYYY-MM lub data"
                  />
                  <DateInput
                    label="Data zakończenia projektu"
                    value={proj.end_date}
                    onChange={(val) =>
                      updateProjectItem(idx, "end_date", val)
                    }
                    placeholder="present, YYYY-MM lub data"
                  />
                </div>

                <Textarea
                  label="Opis projektu"
                  value={proj.description}
                  onChange={(e) =>
                    updateProjectItem(idx, "description", e.target.value)
                  }
                  rows={2}
                />

                <Textarea
                  label="Użyte technologie (rozdzielone przecinkami)"
                  value={projectTechsRaw[idx] ?? proj.technologies.join(", ")}
                  onChange={(e) => handleProjectTechsChange(idx, e.target.value)}
                  placeholder="np. React, TypeScript, Vite, Tailwind CSS"
                  rows={1}
                />
              </div>
            ))}
          </div>

          {/* Bottom Actions for Projects: Add Project & Save Section */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={addProjectItem} className="text-xs h-8">
              <Plus className="h-3.5 w-3.5 mr-1" />
              Dodaj projekt
            </Button>
            {renderSectionSaveButton(projectsSection.id, isSectionDirty(projectsSection.id))}
          </div>
        </div>
      )}

      {/* Education Section */}
      {eduSection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <GraduationCap className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <input
                type="text"
                value={eduSection.title}
                onChange={(e) => updateSectionTitle(eduSection.id, e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(Education)</span>
            </div>
          </div>

          <div className="space-y-4">
            {eduSection.items.map((edu, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950/60 p-4 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-slate-800 dark:text-neutral-200">
                    Wpis #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeEducationItem(idx)}
                    className="text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 cursor-pointer"
                    title="Usuń wpis edukacji"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Uczelnia / Szkoła"
                    value={edu.institution}
                    onChange={(e) =>
                      updateEducationItem(idx, "institution", e.target.value)
                    }
                    required
                  />
                  <Input
                    label="Tytuł / Stopień"
                    value={edu.degree}
                    onChange={(e) =>
                      updateEducationItem(idx, "degree", e.target.value)
                    }
                    placeholder="np. Magister Inżynier"
                  />
                  <div className="sm:col-span-2">
                    <Input
                      label="Kierunek studiów"
                      value={edu.field_of_study}
                      onChange={(e) =>
                        updateEducationItem(idx, "field_of_study", e.target.value)
                      }
                      placeholder="np. Informatyka Stosowana"
                    />
                  </div>
                  <DateInput
                    label="Data / Rok rozpoczęcia"
                    value={edu.start_date}
                    onChange={(val) =>
                      updateEducationItem(idx, "start_date", val)
                    }
                    placeholder="YYYY, YYYY-MM lub data"
                  />
                  <DateInput
                    label="Data / Rok ukończenia"
                    value={edu.end_date}
                    onChange={(val) =>
                      updateEducationItem(idx, "end_date", val)
                    }
                    placeholder="present, YYYY lub data"
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Bottom Actions for Education: Add Entry & Save Section */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={addEducationItem} className="text-xs h-8">
              <Plus className="h-3.5 w-3.5 mr-1" />
              Dodaj edukację
            </Button>
            {renderSectionSaveButton(eduSection.id, isSectionDirty(eduSection.id))}
          </div>
        </div>
      )}

      {/* Certificates Section */}
      {certsSection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <Award className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0" />
              <input
                type="text"
                value={certsSection.title}
                onChange={(e) => updateSectionTitle(certsSection.id, e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(Certificates)</span>
            </div>
          </div>

          <div className="space-y-4">
            {certsSection.items.map((cert, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950/60 p-4 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-slate-800 dark:text-neutral-200">
                    Certyfikat #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeCertificateItem(idx)}
                    className="text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 cursor-pointer"
                    title="Usuń certyfikat"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <Input
                  label="Nazwa certyfikatu"
                  value={cert.name}
                  onChange={(e) =>
                    updateCertificateItem(idx, "name", e.target.value)
                  }
                  required
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <Input
                      label="Organizacja wydająca"
                      value={cert.issuer}
                      onChange={(e) =>
                        updateCertificateItem(idx, "issuer", e.target.value)
                      }
                      placeholder="np. AWS, Microsoft, CNCF"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <DateInput
                      label="Data uzyskania"
                      value={cert.issue_date}
                      onChange={(val) =>
                        updateCertificateItem(idx, "issue_date", val)
                      }
                      placeholder="np. 2023, 2023-08 lub data"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Bottom Actions for Certificates: Add Cert & Save Section */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={addCertificateItem} className="text-xs h-8">
              <Plus className="h-3.5 w-3.5 mr-1" />
              Dodaj certyfikat
            </Button>
            {renderSectionSaveButton(certsSection.id, isSectionDirty(certsSection.id))}
          </div>
        </div>
      )}

      {/* Languages Section */}
      {languagesSection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <Languages className="h-5 w-5 text-cyan-600 dark:text-cyan-400 shrink-0" />
              <input
                type="text"
                value={languagesSection.title}
                onChange={(e) => updateSectionTitle(languagesSection.id, e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(Languages)</span>
            </div>
          </div>

          <div className="space-y-4">
            {(languagesSection.items || []).map((lang, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950/60 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-slate-800 dark:text-neutral-200">
                    Język #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeLanguageItem(idx)}
                    className="text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 cursor-pointer"
                    title="Usuń język"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Nazwa języka"
                    value={lang.name}
                    onChange={(e) => updateLanguageItem(idx, "name", e.target.value)}
                    placeholder="np. Angielski, Niemiecki, Polski"
                    required
                  />
                  <div>
                    <Input
                      label="Poziom biegłości"
                      value={lang.level}
                      onChange={(e) => updateLanguageItem(idx, "level", e.target.value)}
                      placeholder="np. C1, B2, Średniozaawansowany, Biegły, Ojczysty"
                      required
                    />
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {SUGGESTED_LANGUAGE_LEVELS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => updateLanguageItem(idx, "level", preset)}
                          className="px-1.5 py-0.5 text-[10px] rounded border border-slate-200 dark:border-transparent bg-white dark:bg-neutral-900 text-slate-600 dark:text-neutral-400 hover:text-cyan-600 dark:hover:text-cyan-400 hover:border-cyan-500 cursor-pointer transition-colors"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Bottom Actions for Languages */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={addLanguageItem} className="text-xs h-8">
              <Plus className="h-3.5 w-3.5 mr-1" />
              Dodaj język
            </Button>
            {renderSectionSaveButton(languagesSection.id, isSectionDirty(languagesSection.id))}
          </div>
        </div>
      )}

      {/* Trainings Section */}
      {trainingsSection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <BookOpen className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <input
                type="text"
                value={trainingsSection.title}
                onChange={(e) => updateSectionTitle(trainingsSection.id, e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(Trainings)</span>
            </div>
          </div>

          <div className="space-y-4">
            {(trainingsSection.items || []).map((trn, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950/60 p-4 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-slate-800 dark:text-neutral-200">
                    Szkolenie #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeTrainingItem(idx)}
                    className="text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 cursor-pointer"
                    title="Usuń szkolenie"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <Input
                  label="Nazwa szkolenia / kursu"
                  value={trn.name}
                  onChange={(e) => updateTrainingItem(idx, "name", e.target.value)}
                  placeholder="np. Kubernetes Administrator Bootcamp"
                  required
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <Input
                      label="Organizator / Platforma"
                      value={trn.organizer}
                      onChange={(e) => updateTrainingItem(idx, "organizer", e.target.value)}
                      placeholder="np. Udemy, Sages, Coursera"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <DateInput
                      label="Data ukończenia"
                      value={trn.date}
                      onChange={(val) => updateTrainingItem(idx, "date", val)}
                      placeholder="np. 2024, 2024-03 lub data"
                    />
                  </div>
                </div>

                <Textarea
                  label="Opis szkolenia / zdobyte umiejętności (opcjonalnie)"
                  value={trn.description}
                  onChange={(e) => updateTrainingItem(idx, "description", e.target.value)}
                  placeholder="Krótki opis poruszanych zagadnień i zrealizowanych projektów warsztatowych..."
                  rows={2}
                />
              </div>
            ))}
          </div>

          {/* Bottom Actions for Trainings */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={addTrainingItem} className="text-xs h-8">
              <Plus className="h-3.5 w-3.5 mr-1" />
              Dodaj szkolenie
            </Button>
            {renderSectionSaveButton(trainingsSection.id, isSectionDirty(trainingsSection.id))}
          </div>
        </div>
      )}

      {/* Achievements Section */}
      {achievementsSection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <Trophy className="h-5 w-5 text-yellow-600 dark:text-yellow-400 shrink-0" />
              <input
                type="text"
                value={achievementsSection.title}
                onChange={(e) => updateSectionTitle(achievementsSection.id, e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(Achievements)</span>
            </div>
          </div>

          <div className="space-y-4">
            {(achievementsSection.items || []).map((ach, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950/60 p-4 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-slate-800 dark:text-neutral-200">
                    Osiągnięcie #{idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeAchievementItem(idx)}
                    className="text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 p-1 cursor-pointer"
                    title="Usuń osiągnięcie"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <Input
                  label="Nazwa osiągnięcia / nagrody"
                  value={ach.title}
                  onChange={(e) => updateAchievementItem(idx, "title", e.target.value)}
                  placeholder="np. Laureat 1. miejsca w Hackathonie"
                  required
                />

                <Input
                  label="Instytucja przyznająca / Konkurs"
                  value={ach.issuer}
                  onChange={(e) => updateAchievementItem(idx, "issuer", e.target.value)}
                  placeholder="np. Tech Summit Polska, Uczelnia"
                />

                <div className="w-full sm:w-1/3">
                  <DateInput
                    label="Data / Rok uzyskania"
                    value={ach.date}
                    onChange={(val) => updateAchievementItem(idx, "date", val)}
                    placeholder="np. 2023, 2023-10 lub data"
                  />
                </div>

                <Textarea
                  label="Opis osiągnięcia i uzyskane rezultaty (opcjonalnie)"
                  value={ach.description}
                  onChange={(e) => updateAchievementItem(idx, "description", e.target.value)}
                  placeholder="Krótki opis kontekstu, skali projektu oraz wymiernych efektów..."
                  rows={2}
                />
              </div>
            ))}
          </div>

          {/* Bottom Actions for Achievements */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={addAchievementItem} className="text-xs h-8">
              <Plus className="h-3.5 w-3.5 mr-1" />
              Dodaj osiągnięcie
            </Button>
            {renderSectionSaveButton(achievementsSection.id, isSectionDirty(achievementsSection.id))}
          </div>
        </div>
      )}

      {/* Interests Section */}
      {interestsSection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <Heart className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0" />
              <input
                type="text"
                value={interestsSection.title}
                onChange={(e) => updateSectionTitle(interestsSection.id, e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(Interests)</span>
            </div>
          </div>

          <div className="space-y-4">
            <Textarea
              label="Lista zainteresowań (rozdzielone przecinkami)"
              value={interestTagsRaw}
              onChange={(e) => handleInterestsTagsChange(e.target.value)}
              placeholder="np. Kolarstwo gravelowe, Druk 3D, Automatyka domowa, Żeglarstwo"
              rows={1}
            />

            {(interestsSection.items || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {interestsSection.items.map((item, idx) => (
                  <span
                    key={idx}
                    className="rounded bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 px-2.5 py-1 text-xs text-rose-700 dark:text-rose-300 font-medium shadow-xs"
                  >
                    {item}
                  </span>
                ))}
              </div>
            )}

            <Textarea
              label="Opis narracyjny pasji (opcjonalnie)"
              value={interestsSection.content || ""}
              onChange={(e) => updateInterestsContent(e.target.value)}
              placeholder="Krótki akapit opisujący Twoje zainteresowania poza pracą zawodową..."
              rows={3}
            />
          </div>

          {/* Bottom Actions for Interests */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex justify-end">
            {renderSectionSaveButton(interestsSection.id, isSectionDirty(interestsSection.id))}
          </div>
        </div>
      )}

      {/* Custom User-Added Sections */}
      {customSections.map((cs) => {
        const isDirty = isSectionDirty(cs.id);
        return (
          <div key={cs.id} className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
              <div className="flex items-center gap-2 flex-1 mr-4">
                <FolderPlus className="h-5 w-5 text-teal-600 dark:text-teal-400 shrink-0" />
                <input
                  type="text"
                  value={cs.title}
                  onChange={(e) => updateSectionTitle(cs.id, e.target.value)}
                  placeholder="Wpisz nazwę sekcji (np. Języki obce, Zainteresowania, Publikacje)..."
                  className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-dashed border-slate-300 dark:border-neutral-700 hover:border-indigo-500 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5 w-full max-w-md"
                />
              </div>
              <button
                type="button"
                onClick={() => requestRemoveSection(cs.id, cs.title)}
                className="text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 p-1.5 rounded transition-colors cursor-pointer"
                title="Usuń sekcję"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>

            <Textarea
              label="Treść opisowa sekcji (opcjonalnie)"
              value={cs.content || ""}
              onChange={(e) => updateCustomSectionContent(cs.id, e.target.value)}
              placeholder="Wpisz opis lub treść akapitu dla tej sekcji..."
              rows={3}
            />

            <Textarea
              label="Elementy listy punktowanej (każdy element w nowej linii, opcjonalnie)"
              value={(cs.items || []).join("\n")}
              onChange={(e) => updateCustomSectionItems(cs.id, e.target.value)}
              placeholder="Angielski - C1 (Biegle)&#10;Niemiecki - B1 (Podstawowy)"
              rows={3}
            />

            {/* Bottom Save Action for Custom Section */}
            <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex justify-end">
              {renderSectionSaveButton(cs.id, isDirty)}
            </div>
          </div>
        );
      })}

      {/* Add Custom Section Action */}
      <div className="flex justify-center pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={addCustomSection}
          className="border-dashed border-slate-300 dark:border-neutral-700 hover:border-indigo-500 dark:hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/20 py-4 px-6 text-sm font-medium w-full max-w-md"
        >
          <Plus className="h-4 w-4 mr-2" />
          Dodaj własną sekcję do bazy wiedzy
        </Button>
      </div>

      {/* GDPR Clause Section */}
      {clauseSection && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-5 sm:p-6 shadow-none space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 pb-3">
            <div className="flex items-center gap-2 flex-1 mr-4">
              <ShieldCheck className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <input
                type="text"
                value={clauseSection.title}
                onChange={(e) => updateSectionTitle(clauseSection.id, e.target.value)}
                className="font-semibold text-slate-900 dark:text-neutral-100 text-sm bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-indigo-500 outline-none focus:outline-none px-1 py-0.5"
                placeholder="Tytuł sekcji"
              />
              <span className="text-xs text-slate-400 dark:text-neutral-500 font-mono">(RODO / GDPR)</span>
            </div>
          </div>
          <Textarea
            value={clauseSection.content || ""}
            onChange={(e) => updateClauseContent(e.target.value)}
            rows={3}
            placeholder="Treść klauzuli zgody na przetwarzanie danych osobowych..."
          />

          {/* Bottom Save Action for Clause */}
          <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex justify-end">
            {renderSectionSaveButton(clauseSection.id, isSectionDirty(clauseSection.id))}
          </div>
        </div>
      )}

      {/* Bottom Save Action */}
      <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-neutral-800">
        {sectionErrors["all"] && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 dark:bg-rose-950/40 dark:border-rose-900/60 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{sectionErrors["all"]}</span>
          </div>
        )}
        <div className="flex justify-end">
          <Button
            size="lg"
            variant={isAnyDirty ? "primary" : "secondary"}
            onClick={handleSaveAll}
            disabled={!isAnyDirty || !!savingSections["all"]}
            isLoading={!!savingSections["all"]}
            className="px-8 font-semibold shadow-none"
          >
            <Save className="h-5 w-5 mr-2" />
            Zapisz wszystkie zmiany w bazie wiedzy
          </Button>
        </div>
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
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{resetError}</span>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-800 dark:text-rose-300 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
            <p className="leading-relaxed">
              Ta operacja jest nieodwracalna. Wszystkie zmodyfikowane lub dodane przez Ciebie sekcje, doświadczenia i projekty zostaną zastąpione standardowym zestawem demonstracyjnym.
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
              onClick={handleResetConfirm}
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

      {/* Custom Section Delete Confirmation Modal */}
      <Modal
        isOpen={sectionToDelete !== null}
        onClose={() => {
          if (!isDeletingSection) {
            setDeleteSectionError(null);
            setSectionToDelete(null);
          }
        }}
        title="Usunięcie sekcji bazy wiedzy"
        description={
          sectionToDelete
            ? `Czy na pewno chcesz usunąć sekcję „${sectionToDelete.title}” z bazy wiedzy?`
            : ""
        }
        maxWidth="md"
      >
        <div className="space-y-4 pt-2">
          {deleteSectionError && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{deleteSectionError}</span>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <p className="leading-relaxed">
              Sekcja oraz jej konfiguracja domyślna zostaną trwale usunięte. Pozostałe niezapisane zmiany w innych sekcjach zostaną zachowane w edytorze.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-neutral-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDeleteSectionError(null);
                setSectionToDelete(null);
              }}
              disabled={isDeletingSection}
            >
              Anuluj
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDeleteSection}
              disabled={isDeletingSection}
              isLoading={isDeletingSection}
              className="bg-rose-600 hover:bg-rose-700 text-white gap-2"
            >
              <Trash2 className="h-4 w-4" />
              Usuń sekcję
            </Button>
          </div>
        </div>
      </Modal>

      {/* Category Delete Confirmation Modal */}
      <Modal
        isOpen={categoryToDelete !== null}
        onClose={() => setCategoryToDelete(null)}
        title="Usunięcie kategorii umiejętności"
        description={
          categoryToDelete
            ? `Czy na pewno chcesz usunąć kategorię „${categoryToDelete.name}” wraz ze wszystkimi przypisanymi do niej umiejętnościami?`
            : ""
        }
        maxWidth="md"
      >
        <div className="space-y-4 pt-2">
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <p className="leading-relaxed">
              Wszystkie umiejętności należące do tej kategorii zostaną trwale usunięte z Twojego profilu. Pamiętaj, aby po potwierdzeniu zapisać sekcję lub cały profil.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-neutral-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCategoryToDelete(null)}
            >
              Anuluj
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (categoryToDelete !== null) {
                  removeSkillCategory(categoryToDelete.index);
                  setCategoryToDelete(null);
                }
              }}
              className="bg-rose-600 hover:bg-rose-700 text-white gap-2"
            >
              <Trash2 className="h-4 w-4" />
              Usuń kategorię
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
