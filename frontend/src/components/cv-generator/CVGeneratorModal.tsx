import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Sparkles,
  User,
  AlertCircle,
  AlertTriangle,
  Brain,
  Zap,
  Cpu,
  Briefcase,
  FolderGit2,
  GraduationCap,
  Award,
  FileText,
  FileCode,
  Languages,
  BookOpen,
  Trophy,
  Heart,
  Info,
} from "lucide-react";
import { api, ApiError } from "../../lib/api";
import {
  LANGUAGE_BADGE_STYLES,
  LANGUAGE_LABELS,
  LANGUAGE_SHORT_LABELS,
} from "../../lib/constants";
import type {
  AIModelRead,
  BaseCVPresetRead,
  CandidateProfileRead,
  CandidateSectionBlock,
  CVGenerateRequest,
  CVLanguageType,
  CVSectionConfig,
  CVVersionRead,
  JobOfferRead,
  JobOfferSummaryRead,
  LLMProviderType,
  ProjectsSectionBlock,
  SectionGenerationMode,
} from "../../types";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { Textarea } from "../ui/Textarea";
import { Modal } from "../ui/Modal";

interface CVGeneratorModalProps {
  job: JobOfferSummaryRead | JobOfferRead | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (version: CVVersionRead, job: JobOfferSummaryRead | JobOfferRead) => void;
}

interface SectionDefinition {
  id: string;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STANDARD_SECTIONS: SectionDefinition[] = [
  {
    id: "summary",
    title: "O mnie",
    description: "Podsumowanie profilu zawodowego, mocnych stron i celów",
    icon: User,
  },
  {
    id: "skills",
    title: "Umiejętności",
    description: "Kategorie technologii, języków i kompetencji twardych",
    icon: Cpu,
  },
  {
    id: "experience",
    title: "Doświadczenie zawodowe",
    description: "Historia zatrudnienia z uderzającymi punktami osiągnięć",
    icon: Briefcase,
  },
  {
    id: "projects",
    title: "Projekty",
    description: "Najważniejsze realizacje, architektura i stack technologiczny",
    icon: FolderGit2,
  },
  {
    id: "education",
    title: "Edukacja",
    description: "Uczelnie, stopnie naukowe oraz kierunki kształcenia",
    icon: GraduationCap,
  },
  {
    id: "certificates",
    title: "Certyfikaty",
    description: "Uprawnienia branżowe, licencje i ukończone akredytacje",
    icon: Award,
  },
  {
    id: "languages",
    title: "Znajomość języków",
    description: "Języki obce i ojczyste z poziomami biegłości",
    icon: Languages,
  },
  {
    id: "trainings",
    title: "Szkolenia",
    description: "Kursy specjalistyczne, warsztaty i programy szkoleniowe",
    icon: BookOpen,
  },
  {
    id: "achievements",
    title: "Osiągnięcia",
    description: "Nagrody, wyróżnienia, hackathony i kluczowe sukcesy",
    icon: Trophy,
  },
  {
    id: "interests",
    title: "Zainteresowania",
    description: "Pasje, hobby i zainteresowania pozazawodowe",
    icon: Heart,
  },
  {
    id: "clause",
    title: "Klauzula RODO",
    description: "Zgoda na przetwarzanie danych osobowych pod danego pracodawcę",
    icon: FileText,
  },
];

function isCandidateSectionBlock(val: unknown): val is CandidateSectionBlock {
  return (
    typeof val === "object" &&
    val !== null &&
    "id" in val &&
    typeof val.id === "string" &&
    "type" in val &&
    typeof val.type === "string"
  );
}

/**
 * Check if a specific section has data in the given baseline sections array.
 */
function isSectionEmptyInBaseline(
  secId: string,
  baselineSections: CandidateSectionBlock[] | undefined
): boolean {
  if (!baselineSections || !Array.isArray(baselineSections)) {
    return true;
  }
  const block = baselineSections.find(
    (s) => s.id === secId || s.type === secId
  );

  if (!block) {
    return true;
  }

  const type = block.type || block.id;

  if (type === "summary" || type === "clause") {
    const text = "content" in block && typeof block.content === "string" ? block.content : "";
    return text.trim().length === 0;
  }

  if (type === "skills") {
    if (!("items" in block) || !Array.isArray(block.items) || block.items.length === 0) {
      return true;
    }
    return !block.items.some((cat) => {
      if (typeof cat === "string") return cat.trim().length > 0;
      if (cat && typeof cat === "object" && "skills" in cat && Array.isArray(cat.skills)) {
        return cat.skills.length > 0;
      }
      return false;
    });
  }

  if (type === "interests") {
    const hasItems =
      "items" in block &&
      Array.isArray(block.items) &&
      block.items.some((i) => typeof i === "string" && i.trim().length > 0);
    return !hasItems;
  }

  if (type === "custom") {
    const hasItems =
      "items" in block &&
      Array.isArray(block.items) &&
      block.items.some((i) => typeof i === "string" && i.trim().length > 0);
    const hasContent =
      "content" in block && typeof block.content === "string" && block.content.trim().length > 0;
    return !hasItems && !hasContent;
  }

  // List sections: experience, projects, education, certificates, languages, trainings, achievements
  if ("items" in block && Array.isArray(block.items)) {
    return block.items.length === 0;
  }

  return true;
}

function getBaselineSectionsForPreset(
  presetId: string,
  presetsList: BaseCVPresetRead[],
  profile: CandidateProfileRead | null
): CandidateSectionBlock[] {
  if (presetId.trim()) {
    const preset = presetsList.find((p) => p.id === presetId);
    if (preset && preset.layout_schema) {
      if (
        typeof preset.layout_schema === "object" &&
        "sections" in preset.layout_schema &&
        Array.isArray(preset.layout_schema.sections)
      ) {
        return preset.layout_schema.sections;
      }
      const rawSchema: unknown = preset.layout_schema;
      if (Array.isArray(rawSchema)) {
        return rawSchema.filter(isCandidateSectionBlock);
      }
    }
    return [];
  }
  return profile?.sections || [];
}

export const CVGeneratorModal: React.FC<CVGeneratorModalProps> = ({
  job,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [presets, setPresets] = useState<BaseCVPresetRead[]>([]);
  const [candidateProfile, setCandidateProfile] = useState<CandidateProfileRead | null>(null);
  const [availableSections, setAvailableSections] = useState<SectionDefinition[]>(STANDARD_SECTIONS);
  const defaultModesRef = useRef<Record<string, SectionGenerationMode>>({});

  // Form State
  const [selectedPresetId, setSelectedPresetId] = useState<string>("");
  const selectedPresetIdRef = useRef(selectedPresetId);
  selectedPresetIdRef.current = selectedPresetId;
  const [llmEngine, setLlmEngine] = useState<string>("default");
  const [registeredModels, setRegisteredModels] = useState<AIModelRead[]>([]);
  const [assignedModelName, setAssignedModelName] = useState<string | null>(null);
  const [assignedThinkingDefault, setAssignedThinkingDefault] = useState<boolean>(false);
  const [useDefaultApiKey, setUseDefaultApiKey] = useState(true);
  const [customApiKey, setCustomApiKey] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [language, setLanguage] = useState<CVLanguageType>("pl");
  const [targetPages, setTargetPages] = useState<1 | 2 | null>(null);
  const [customInstructions, setCustomInstructions] = useState("");
  const [enableThinking, setEnableThinking] = useState(false);
  const [hasCustomSystemPrompt, setHasCustomSystemPrompt] = useState(false);

  // Map of sectionId -> mode ('off' | 'raw' | 'ai')
  const [sectionModes, setSectionModes] = useState<Record<string, SectionGenerationMode>>({
    summary: "ai",
    skills: "ai",
    experience: "ai",
    projects: "ai",
    education: "raw",
    certificates: "raw",
    languages: "raw",
    trainings: "raw",
    achievements: "ai",
    interests: "raw",
    clause: "ai",
  });

  // Active baseline sections from preset or candidate profile
  const activeBaselineSections = useMemo(() => {
    return getBaselineSectionsForPreset(selectedPresetId, presets, candidateProfile);
  }, [selectedPresetId, presets, candidateProfile]);

  const firstProjectName = useMemo(() => {
    const projectsBlock = activeBaselineSections.find(
      (block): block is ProjectsSectionBlock =>
        (block.type === "projects" || block.id === "projects") &&
        "items" in block &&
        Array.isArray(block.items)
    );
    if (!projectsBlock || projectsBlock.items.length === 0) {
      return null;
    }
    const firstItem = projectsBlock.items[0];
    if (
      firstItem &&
      typeof firstItem === "object" &&
      "name" in firstItem &&
      typeof firstItem.name === "string" &&
      firstItem.name.trim().length > 0
    ) {
      return firstItem.name.trim();
    }
    return null;
  }, [activeBaselineSections]);

  const hasActiveSection = useMemo(
    () => availableSections.some((sec) => (sectionModes[sec.id] || "ai") !== "off"),
    [availableSections, sectionModes]
  );

  // Generation state
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStage, setGenerationStage] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const stageIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const jobId = job?.id;
  const jobLanguage = job?.language;
  const offerLanguage: CVLanguageType = jobLanguage === "en" ? "en" : "pl";

  const selectedPreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) || null,
    [presets, selectedPresetId]
  );

  const selectedPresetLanguage: CVLanguageType | null = selectedPreset
    ? selectedPreset.language === "en"
      ? "en"
      : "pl"
    : null;

  const hasPresetOfferLanguageMismatch =
    selectedPresetLanguage !== null && selectedPresetLanguage !== offerLanguage;

  useEffect(() => {
    if (!isOpen && stageIntervalRef.current !== null) {
      clearInterval(stageIntervalRef.current);
      stageIntervalRef.current = null;
    }
    return () => {
      if (stageIntervalRef.current !== null) {
        clearInterval(stageIntervalRef.current);
        stageIntervalRef.current = null;
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    let isCancelled = false;
    setCustomInstructions("");
    setErrorMessage(null);
    setIsGenerating(false);
    setLanguage(jobLanguage === "en" ? "en" : "pl");

    const loadInitialData = async () => {
      try {
        const [presetsData, profileData, settingsData] = await Promise.all([
          api.presets.list().catch(() => [] as BaseCVPresetRead[]),
          api.candidate.get().catch(() => null as CandidateProfileRead | null),
          api.settings.get().catch(() => null),
        ]);

        if (isCancelled) return;

        setPresets(presetsData);
        setCandidateProfile(profileData);

        setLlmEngine("default");
        const modelsList = settingsData?.models || [];
        setRegisteredModels(modelsList);

        if (settingsData?.tasks_config?.cv_generation) {
          const cvGenConfig = settingsData.tasks_config.cv_generation;
          const primaryModel =
            modelsList.find((m) => m.id === cvGenConfig.primary_model_id) ||
            (modelsList.length === 1 ? modelsList[0] : undefined);
          const initialThinking = primaryModel
            ? primaryModel.enable_thinking
            : cvGenConfig.routing_mode === "cloud"
              ? cvGenConfig.cloud_model.enable_thinking
              : cvGenConfig.local_model.enable_thinking;
          setAssignedModelName(primaryModel ? primaryModel.name : null);
          setAssignedThinkingDefault(Boolean(initialThinking));
          setEnableThinking(Boolean(initialThinking));
          setHasCustomSystemPrompt(Boolean(cvGenConfig.system_prompt?.trim()));
        } else {
          setAssignedModelName(modelsList.length === 1 ? modelsList[0].name : null);
          setAssignedThinkingDefault(
            modelsList.length === 1 ? Boolean(modelsList[0].enable_thinking) : false
          );
          setEnableThinking(modelsList.length === 1 ? Boolean(modelsList[0].enable_thinking) : false);
          setHasCustomSystemPrompt(false);
        }

        // Assemble sections: standard + custom from candidate profile
        const sectionsList: SectionDefinition[] = [...STANDARD_SECTIONS];
        const initialModes: Record<string, SectionGenerationMode> = {
          summary: "ai",
          skills: "ai",
          experience: "ai",
          projects: "ai",
          education: "raw",
          certificates: "raw",
          languages: "raw",
          trainings: "raw",
          achievements: "ai",
          interests: "raw",
          clause: "ai",
        };

        if (profileData) {
          // Find custom sections
          if (profileData.sections) {
            profileData.sections.forEach((sec) => {
              if (sec.type === "custom") {
                const existing = sectionsList.find((s) => s.id === sec.id);
                if (!existing) {
                  sectionsList.push({
                    id: sec.id,
                    title: sec.title || "Własna sekcja",
                    description: "Niestandardowa sekcja z Twojej bazy wiedzy",
                    icon: FileCode,
                  });
                  initialModes[sec.id] = "raw";
                }
              }
            });
          }

          // Apply saved default_sections from profile
          if (profileData.default_sections && Array.isArray(profileData.default_sections)) {
            profileData.default_sections.forEach((item) => {
              if (typeof item === "string") {
                initialModes[item] = "ai";
              } else if (item && typeof item === "object" && item.id) {
                initialModes[item.id] = item.mode || "ai";
              }
            });
          }
        }

        defaultModesRef.current = initialModes;

        // Determine initial baseline sections
        const initialBaseline = getBaselineSectionsForPreset(
          selectedPresetIdRef.current,
          presetsData,
          profileData
        );

        const computedModes: Record<string, SectionGenerationMode> = {};
        sectionsList.forEach((sec) => {
          const empty = isSectionEmptyInBaseline(sec.id, initialBaseline);
          if (empty) {
            computedModes[sec.id] = "off";
          } else {
            computedModes[sec.id] = initialModes[sec.id] || "ai";
          }
        });

        setAvailableSections(sectionsList);
        setSectionModes(computedModes);
      } catch {
        // Fallback
      }
    };

    loadInitialData();

    return () => {
      isCancelled = true;
    };
  }, [isOpen, jobId, jobLanguage]);

  const handlePresetChange = (newPresetId: string) => {
    setSelectedPresetId(newPresetId);
    const newBaseline = getBaselineSectionsForPreset(newPresetId, presets, candidateProfile);

    setSectionModes((prev) => {
      const nextModes = { ...prev };
      availableSections.forEach((sec) => {
        const empty = isSectionEmptyInBaseline(sec.id, newBaseline);
        if (empty) {
          nextModes[sec.id] = "off";
        } else if (nextModes[sec.id] === "off") {
          // If section was set to 'off' because it was previously empty,
          // restore its baseline default mode
          nextModes[sec.id] = defaultModesRef.current[sec.id] || "ai";
        }
      });
      return nextModes;
    });
  };

  const handleSetSectionMode = (secId: string, mode: SectionGenerationMode) => {
    const empty = isSectionEmptyInBaseline(secId, activeBaselineSections);
    if (empty && mode !== "off") {
      return;
    }
    setSectionModes((prev) => ({
      ...prev,
      [secId]: mode,
    }));
  };

  const handleAppendSuggestion = (suggestion: string) => {
    setCustomInstructions((prev) => {
      const trimmedPrev = prev.trim();
      if (!trimmedPrev) {
        return suggestion.slice(0, 2000);
      }
      if (trimmedPrev.toLowerCase().includes(suggestion.toLowerCase())) {
        return prev;
      }
      const separator = /[.!?]$/.test(trimmedPrev) ? " " : ". ";
      return `${trimmedPrev}${separator}${suggestion}`.slice(0, 2000);
    });
  };

  const stages = [
    "Analiza profilu i wymagań oferty pracy...",
    "Ekstrakcja kluczowych słów i kompetencji...",
    "Synteza sekcji zawodowych przez model LLM...",
    "Kompilacja szablonu Typst i zapis wersji v1...",
  ];

  const handleGenerate = async () => {
    if (!job || !hasActiveSection) return;

    if (stageIntervalRef.current !== null) {
      clearInterval(stageIntervalRef.current);
      stageIntervalRef.current = null;
    }

    try {
      setIsGenerating(true);
      setErrorMessage(null);
      setGenerationStage(0);

      // Simulate step progression for pleasant 2D animation
      stageIntervalRef.current = setInterval(() => {
        setGenerationStage((prev) => (prev < 3 ? prev + 1 : prev));
      }, 1400);

      // Convert section modes to CVSectionConfig array
      const sectionsConfig: CVSectionConfig[] = availableSections.map((sec) => ({
        id: sec.id,
        mode: sectionModes[sec.id] || "ai",
      }));

      // Map llmEngine / selected registry model to request fields
      let providerValue: LLMProviderType = "default";
      let selectedAiModelId: string | null = null;
      if (llmEngine.startsWith("model:")) {
        selectedAiModelId = llmEngine.slice("model:".length);
      } else if (llmEngine === "local") {
        providerValue = "local";
      } else if (llmEngine === "api") {
        providerValue = "api";
      }

      const requestPayload: CVGenerateRequest = {
        job_offer_id: job.id,
        sections: sectionsConfig,
        preset_id: selectedPresetId.trim() ? selectedPresetId : null,
        tailoring_mode: "full",
        language: language,
        target_pages: targetPages,
        custom_instructions: customInstructions.trim() || null,
        llm_provider: providerValue,
        llm_model:
          (llmEngine === "local" || llmEngine === "api") && customModel.trim()
            ? customModel.trim()
            : null,
        api_key:
          llmEngine === "api" && !useDefaultApiKey && customApiKey.trim()
            ? customApiKey.trim()
            : null,
        enable_thinking: enableThinking,
        ai_model_id: selectedAiModelId,
      };

      const newVersion = await api.cv.generate(requestPayload);

      // Trigger success callback to open Split-View CV Editor
      onSuccess(newVersion, job);
    } catch (err: unknown) {
      setIsGenerating(false);
      if (err instanceof ApiError && err.detail) {
        setErrorMessage(err.detail);
      } else if (err instanceof Error && err.message) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage(
          "Wystąpił błąd podczas generowania CV. Upewnij się, że usługa LLM jest dostępna."
        );
      }
    } finally {
      if (stageIntervalRef.current !== null) {
        clearInterval(stageIntervalRef.current);
        stageIntervalRef.current = null;
      }
    }
  };

  if (!job) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={isGenerating ? () => {} : onClose}
      title="Generator dopasowanego CV (AI)"
      description={`Dostosuj dokument aplikacyjny do oferty: ${
        job.role_title || "Stanowisko"
      } w ${job.company_name || "Firma"}`}
      maxWidth="2xl"
    >
      {isGenerating ? (
        /* 2D Loading Animation View */
        <div className="py-12 px-4 flex flex-col items-center justify-center text-center space-y-6">
          <div className="relative">
            {/* Pulsing ring animation */}
            <div className="absolute -inset-4 rounded-full bg-brand-500/20 animate-ping" />
            <div className="relative h-20 w-20 rounded-2xl bg-gradient-to-tr from-brand-600 to-brand-400 flex items-center justify-center shadow-none">
              <Sparkles className="h-10 w-10 text-white animate-spin" />
            </div>
          </div>

          <div className="space-y-2 max-w-md">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Inteligentne dopasowywanie CV w toku...
            </h3>
            <p className="text-sm font-semibold text-brand-600 dark:text-brand-400 animate-pulse">
              {stages[generationStage]}
            </p>
          </div>

          {/* Stepper pills */}
          <div className="flex items-center gap-2 pt-4">
            {stages.map((_, idx) => (
              <div
                key={idx}
                className={`h-2 rounded-full transition-all duration-500 ${
                  idx <= generationStage
                    ? "w-8 bg-brand-600 dark:bg-brand-500"
                    : "w-2 bg-slate-200 dark:bg-neutral-800"
                }`}
              />
            ))}
          </div>

          <p className="text-xs text-slate-400 dark:text-neutral-500 max-w-xs">
            Model językowy weryfikuje Twoje doświadczenie z wymaganiami oferty,
            formułując uderzające punkty osiągnięć.
          </p>
        </div>
      ) : (
        /* Configuration Form View */
        <div className="space-y-6">
          {(job.status === "inbox" ||
            job.status === "parsing" ||
            job.status === "failed_parsing") && (
            <div className="rounded-xl bg-amber-50/90 border border-amber-200 p-3 text-xs text-amber-900 dark:bg-neutral-950 dark:border-transparent dark:text-amber-300 flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
              <span>
                Oferta pracy nie została jeszcze w pełni przeanalizowana przez AI — generowanie CV oprze się bezpośrednio na surowym tekście ogłoszenia.
              </span>
            </div>
          )}

          {errorMessage && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 dark:bg-neutral-950 dark:border-transparent dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* 1. Base Template Selection */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
              1. Szablon bazowy:
            </label>
            <Select
              value={selectedPresetId}
              onChange={(e) => handlePresetChange(e.target.value)}
              helperText="Brak wyboru szablonu oznacza użycie danych z całej bazy wiedzy."
            >
              <option value="">Brak szablonu (użyj całej bazy wiedzy)</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.language.toUpperCase()})
                </option>
              ))}
            </Select>

            {hasPresetOfferLanguageMismatch && selectedPresetLanguage && (
              <div
                role="status"
                className="rounded-xl bg-amber-50/90 border border-amber-200 p-3 text-xs text-amber-900 dark:bg-neutral-950 dark:border-transparent dark:text-amber-300 flex items-start gap-2.5"
              >
                <Info className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                <span>
                  Rozbieżność językowa: wybrany szablon bazowy jest w języku{" "}
                  <strong className="font-semibold">
                    {LANGUAGE_LABELS[selectedPresetLanguage]}
                  </strong>
                  , natomiast oferta jest w języku{" "}
                  <strong className="font-semibold">
                    {LANGUAGE_LABELS[offerLanguage]}
                  </strong>
                  . Sekcje w trybie „Z bazy wiedzy” zachowają język szablonu, a
                  sekcje „Generuj AI” zostaną wygenerowane w języku wybranym w
                  kroku 3.
                </span>
              </div>
            )}
          </div>

          {/* 2. AI Engine Selection */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
                2. Silnik AI:
              </label>
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${
                  hasCustomSystemPrompt
                    ? "bg-brand-50 text-brand-700 border-brand-200 dark:bg-neutral-950 dark:border-transparent dark:text-brand-300"
                    : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-neutral-950 dark:border-transparent dark:text-neutral-400"
                }`}
              >
                <Info className="h-3 w-3 shrink-0" />
                {hasCustomSystemPrompt
                  ? "Własny prompt systemowy aktywny (Ustawienia)"
                  : "Domyślny prompt systemowy (Ustawienia)"}
              </span>
            </div>

            <Select
              value={llmEngine}
              onChange={(e) => {
                const next = e.target.value;
                setLlmEngine(next);
                if (next.startsWith("model:")) {
                  const found = registeredModels.find(
                    (m) => m.id === next.slice("model:".length)
                  );
                  if (found) setEnableThinking(Boolean(found.enable_thinking));
                } else if (next === "default") {
                  setEnableThinking(assignedThinkingDefault);
                }
              }}
            >
              <option value="default">
                {assignedModelName
                  ? `Domyślny dla akcji (${assignedModelName})`
                  : "Domyślnie (zgodnie z ustawieniami)"}
              </option>
              {registeredModels.map((m) => (
                <option key={m.id} value={`model:${m.id}`}>
                  {m.name} ({m.kind === "local" ? "Lokalny" : "Chmura"} •{" "}
                  {m.is_verified ? "Zweryfikowany" : "Niezweryfikowany"})
                </option>
              ))}
              <option value="local">Własny model lokalny (Ollama)...</option>
              <option value="api">Własne API w chmurze / inny klucz...</option>
            </Select>

            {/* API Options */}
            {llmEngine === "api" && (
              <div className="p-4 rounded-2xl bg-slate-50/60 dark:bg-neutral-950 border border-slate-200/80 dark:border-transparent space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer text-xs font-medium text-slate-700 dark:text-neutral-300">
                  <input
                    type="checkbox"
                    checked={useDefaultApiKey}
                    onChange={(e) => setUseDefaultApiKey(e.target.checked)}
                    className="rounded border-slate-300 dark:border-neutral-700 text-brand-600 focus:ring-brand-500 h-4 w-4"
                  />
                  <span>Użyj domyślnego klucza API z konfiguracji serwera</span>
                </label>

                <Input
                  label="Własny klucz API"
                  type="password"
                  placeholder={
                    useDefaultApiKey
                      ? "Aktywny klucz domyślny z pliku .env"
                      : "Wklej swój klucz API (np. AIza..., sk-or-... lub sk-...)"
                  }
                  value={customApiKey}
                  onChange={(e) => setCustomApiKey(e.target.value)}
                  disabled={useDefaultApiKey}
                  helperText={
                    useDefaultApiKey
                      ? "Odznacz powyższy checkbox, aby podać inny klucz API."
                      : "System automatycznie rozpozna dostawcę (Gemini, OpenAI lub OpenRouter) na podstawie formatu klucza."
                  }
                />
              </div>
            )}

            {/* Optional Model Override (shown only for manual local/api override) */}
            {(llmEngine === "local" || llmEngine === "api") && (
              <Input
                label="Niestandardowa nazwa modelu (Opcjonalnie)"
                placeholder={
                  llmEngine === "local"
                    ? "np. qwen2.5:14b, deepseek-r1:14b"
                    : "np. gemini-2.5-flash, gpt-4o-mini, deepseek/deepseek-v4.1-flash-1214"
                }
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                helperText="Pozostaw puste, aby zastosować zalecany model domyślny dla wybranego silnika."
              />
            )}

            {/* Thinking / Reasoning Mode Switch */}
            <div className="flex items-center justify-between p-3.5 rounded-2xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950">
              <span className="text-xs font-semibold text-slate-700 dark:text-neutral-300">
                Tryb pracy modelu:
              </span>

              {/* 2-Option Switch: Tryb namysłu (LEFT), Natychmiastowa odpowiedź (RIGHT) */}
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-transparent p-0.5 bg-slate-100 dark:bg-neutral-900 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setEnableThinking(true)}
                  className={`px-3 py-1.5 rounded-lg transition-colors duration-150 flex items-center gap-1.5 select-none whitespace-nowrap font-semibold cursor-pointer ${
                    enableThinking
                      ? "bg-brand-600 text-white shadow-none dark:bg-brand-600 dark:text-white"
                      : "bg-transparent text-slate-500 hover:text-slate-800 dark:bg-transparent dark:text-neutral-400 dark:hover:text-white"
                  }`}
                >
                  <Brain className="h-3.5 w-3.5 shrink-0" />
                  Tryb namysłu
                </button>
                <button
                  type="button"
                  onClick={() => setEnableThinking(false)}
                  className={`px-3 py-1.5 rounded-lg transition-colors duration-150 flex items-center gap-1.5 select-none whitespace-nowrap font-semibold cursor-pointer ${
                    !enableThinking
                      ? "bg-amber-500 text-white shadow-none dark:bg-amber-500 dark:text-white"
                      : "bg-transparent text-slate-500 hover:text-slate-800 dark:bg-transparent dark:text-neutral-400 dark:hover:text-white"
                  }`}
                >
                  <Zap className="h-3.5 w-3.5 shrink-0" />
                  Natychmiastowa odpowiedź
                </button>
              </div>
            </div>
          </div>

          {/* 3. Output Language */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
                3. Język wyjściowy CV:
              </label>
              {(() => {
                const offerLang = job.language === "en" ? "en" : "pl";
                return (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${LANGUAGE_BADGE_STYLES[offerLang]}`}
                    title={`Wykryty język oferty: ${LANGUAGE_LABELS[offerLang]}`}
                  >
                    Język oferty: {LANGUAGE_SHORT_LABELS[offerLang]}
                  </span>
                );
              })()}
            </div>
            <Select
              value={language}
              onChange={(e) => setLanguage(e.target.value as CVLanguageType)}
            >
              <option value="pl">Polski (PL)</option>
              <option value="en">Angielski (ENG)</option>
            </Select>

            {/* Target Page Budget Selector */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div>
                <span className="text-xs font-semibold text-slate-700 dark:text-neutral-300">
                  Docelowa objętość CV (budżet stron):
                </span>
                <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                  Gdy CV przekroczy wybrany limit, AI automatycznie skompresuje treść na podstawie kompilacji Typst.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-transparent p-0.5 bg-slate-100 dark:bg-neutral-900 text-xs font-medium">
                {(
                  [
                    { value: null, label: "Automatycznie" },
                    { value: 1 as const, label: "1 strona" },
                    { value: 2 as const, label: "2 strony" },
                  ] as const
                ).map((opt) => {
                  const active = targetPages === opt.value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => setTargetPages(opt.value)}
                      className={`px-3 py-1.5 rounded-lg transition-colors duration-150 select-none whitespace-nowrap font-semibold cursor-pointer ${
                        active
                          ? "bg-brand-600 text-white shadow-none dark:bg-brand-600 dark:text-white"
                          : "bg-transparent text-slate-600 hover:text-slate-900 dark:bg-transparent dark:text-neutral-400 dark:hover:text-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 4. Short Per-CV Instructions (Prominent Placement Above Sections List) */}
          <div className="space-y-2.5 p-4 rounded-2xl border border-brand-200/70 bg-brand-50/30 dark:border-transparent dark:bg-neutral-950">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="cv-custom-instructions"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300"
              >
                4. Krótka instrukcja do generowanego CV (Opcjonalna):
              </label>
              <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-neutral-400 shrink-0">
                {customInstructions.length} / 2000
              </span>
            </div>

            <Textarea
              id="cv-custom-instructions"
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              placeholder="np. „Skup się na moim projekcie X” albo „Podkreśl moje nastawienie na naukę i szybkie przyswajanie technologii”..."
              maxLength={2000}
              rows={3}
            />

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-neutral-400 mr-1">
                Szybkie podpowiedzi:
              </span>
              {[
                ...(firstProjectName
                  ? [`Skup się na moim projekcie ${firstProjectName}`]
                  : []),
                "Podkreśl moje nastawienie na naukę",
                "Zwięzła forma (1 strona)",
                "Akcent na umiejętności techniczne",
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleAppendSuggestion(chip)}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer border border-slate-200/80 bg-white text-slate-700 hover:bg-brand-50 hover:text-brand-700 hover:border-brand-200 dark:border-transparent dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-brand-950/70 dark:hover:text-brand-300"
                >
                  + {chip}
                </button>
              ))}
            </div>
          </div>

          {/* 5. Sections to Generate (Full Width Stack with 3-Position Toggles) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
                5. Sekcje do wygenerowania:
              </label>
              <span className="text-[11px] text-slate-400 dark:text-neutral-500">
                Domyślne ustawienia pobrane z Bazy Wiedzy
              </span>
            </div>

            <div className="space-y-2.5">
              {availableSections.map((sec) => {
                const IconComponent = sec.icon;
                const isEmpty = isSectionEmptyInBaseline(sec.id, activeBaselineSections);
                const currentMode = sectionModes[sec.id] || "ai";
                const isOff = currentMode === "off";
                const isRaw = currentMode === "raw";
                const isAi = currentMode === "ai";
                const emptyMessage = selectedPresetId.trim()
                  ? "Brak danych w wybranym szablonie"
                  : "Brak danych w bazie wiedzy";

                return (
                  <div
                    key={sec.id}
                    className={`w-full flex flex-col sm:flex-row sm:items-center justify-between p-3.5 rounded-2xl border transition-colors duration-150 gap-3 ${
                      isOff
                        ? "bg-slate-50/60 dark:bg-neutral-950/40 border-slate-200/60 dark:border-transparent opacity-70"
                        : isAi
                        ? "bg-brand-50/30 dark:bg-neutral-900 border-2 border-brand-200/90 dark:border-brand-500/40 shadow-none"
                        : "bg-white dark:bg-neutral-900 border border-slate-200/80 dark:border-transparent shadow-none"
                    }`}
                  >
                    {/* Section Info */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`p-2 rounded-xl shrink-0 ${
                          isOff
                            ? "bg-slate-200 dark:bg-neutral-800 text-slate-400 dark:text-neutral-500"
                            : isAi
                            ? "bg-brand-100 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400"
                            : "bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300"
                        }`}
                      >
                        <IconComponent className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-sm font-semibold truncate ${
                              isOff
                                ? "text-slate-400 dark:text-neutral-500"
                                : "text-slate-900 dark:text-white"
                            }`}
                          >
                            {sec.title}
                          </span>
                          {isEmpty && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-100/80 dark:bg-neutral-950 px-2 py-0.5 rounded-md border border-amber-300 dark:border-transparent">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              {emptyMessage}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-neutral-400 truncate">
                          {sec.description}
                        </p>
                      </div>
                    </div>

                    {/* 3-Position Toggle Switch */}
                    <div className="inline-flex shrink-0 self-end sm:self-auto rounded-xl border border-slate-200 dark:border-transparent p-0.5 bg-slate-100 dark:bg-neutral-950 text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => handleSetSectionMode(sec.id, "off")}
                        className={`px-2.5 py-1 rounded-lg transition-colors duration-150 select-none whitespace-nowrap font-semibold cursor-pointer ${
                          isOff
                            ? "bg-white dark:bg-neutral-800 text-slate-800 dark:text-neutral-100 shadow-none"
                            : "bg-transparent text-slate-500 hover:text-slate-800 dark:bg-transparent dark:text-neutral-400 dark:hover:text-white"
                        }`}
                      >
                        Nie umieszczaj
                      </button>
                      <button
                        type="button"
                        disabled={isEmpty}
                        title={isEmpty ? emptyMessage : undefined}
                        onClick={() => !isEmpty && handleSetSectionMode(sec.id, "raw")}
                        className={`px-2.5 py-1 rounded-lg transition-colors duration-150 select-none whitespace-nowrap font-semibold ${
                          isEmpty
                            ? "bg-transparent opacity-35 cursor-not-allowed text-slate-400 dark:bg-transparent dark:text-neutral-600"
                            : isRaw
                            ? "bg-slate-700 dark:bg-neutral-700 text-white shadow-none cursor-pointer"
                            : "bg-transparent text-slate-500 hover:text-slate-800 dark:bg-transparent dark:text-neutral-400 dark:hover:text-white cursor-pointer"
                        }`}
                      >
                        Z bazy wiedzy
                      </button>
                      <button
                        type="button"
                        disabled={isEmpty}
                        title={isEmpty ? emptyMessage : undefined}
                        onClick={() => !isEmpty && handleSetSectionMode(sec.id, "ai")}
                        className={`px-2.5 py-1 rounded-lg transition-colors duration-150 flex items-center gap-1 select-none whitespace-nowrap font-bold ${
                          isEmpty
                            ? "bg-transparent opacity-35 cursor-not-allowed text-slate-400 dark:bg-transparent dark:text-neutral-600"
                            : isAi
                            ? "bg-brand-600 dark:bg-brand-600 text-white shadow-none cursor-pointer"
                            : "bg-transparent text-slate-500 hover:text-slate-800 dark:bg-transparent dark:text-neutral-400 dark:hover:text-white cursor-pointer"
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

          {!hasActiveSection && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 dark:bg-neutral-950 dark:border-transparent dark:text-amber-300 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Wybierz co najmniej jedną sekcję (tryb „Z bazy wiedzy” lub „Generuj AI”), aby wygenerować CV.
              </span>
            </div>
          )}

          {/* Dialog Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-neutral-800">
            <Button variant="outline" onClick={onClose} className="rounded-xl">
              Anuluj
            </Button>
            <Button
              variant="success"
              onClick={handleGenerate}
              disabled={!hasActiveSection}
              className="px-6 font-bold rounded-xl shadow-none"
            >
              <Sparkles className="h-4 w-4 mr-2" />
              Generuj dedykowane CV (v1)
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
