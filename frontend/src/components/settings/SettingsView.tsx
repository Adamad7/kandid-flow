import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Brain,
  BrainCircuit,
  Check,
  Save,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Cpu,
  Edit3,
  FileText,
  Info,
  Layers,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Server,
  Sparkles,
  Target,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { api } from "../../lib/api";
import type {
  AIModelCreate,
  AIModelKindType,
  AIModelProviderType,
  AIModelRead,
  AIModelUpdate,
  AITaskType,
  AITasksConfig,
  AppSettingsRead,
  AppSettingsUpdate,
  OllamaModelItem,
  ReasoningEffortType,
  TaskModelConfig,
} from "../../types";
import { Button } from "../ui/Button";
import {
  toAnchorRect,
  useConfirm,
  type AnchorRect,
} from "../ui/FeedbackProvider";
import { Input } from "../ui/Input";
import { Modal } from "../ui/Modal";
import { Select } from "../ui/Select";
import { Textarea } from "../ui/Textarea";

interface TaskMetadata {
  key: AITaskType;
  title: string;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}

const AI_TASKS: TaskMetadata[] = [
  {
    key: "job_parsing",
    title: "Parsowanie ofert pracy",
    badge: "Oferty",
    icon: FileText,
    description:
      "Ekstrakcja wymagań, stacku i trybu pracy ze stron ogłoszeń trafiających do kolejki.",
  },
  {
    key: "job_matching",
    title: "Dopasowanie kandydata do oferty",
    badge: "Dopasowanie",
    icon: Target,
    description:
      "Ocena zgodności profilu kandydata z wymaganiami oferty, analiza luk i rekomendacje.",
  },
  {
    key: "knowledge_base_parsing",
    title: "Parsowanie bazy wiedzy",
    badge: "Baza wiedzy",
    icon: BrainCircuit,
    description:
      "Strukturyzacja wklejonego tekstu lub pliku .txt/.md do profilu wiedzy kandydata.",
  },
  {
    key: "cv_generation",
    title: "Generowanie CV pod ofertę",
    badge: "Generowanie",
    icon: Sparkles,
    description:
      "Dobór projektów, doświadczenia i redakcja spersonalizowanego CV pod wybrane ogłoszenie.",
  },
  {
    key: "cv_refinement",
    title: "Dostosowywanie sekcji CV",
    badge: "Sekcje CV",
    icon: Edit3,
    description:
      "Punktowe dopracowywanie i skracanie pojedynczych bloków w edytorze CV.",
  },
];

const LOCAL_CONTEXT_PRESETS = [8192, 16384, 32768, 65536, 131072];
const CLOUD_CONTEXT_PRESETS = [16384, 32768, 65536, 128000, 200000];

const GEMINI_MODEL_SUGGESTIONS = [
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
  "gemini-2.5-flash",
];

const OPENAI_MODEL_SUGGESTIONS = ["gpt-4o-mini", "gpt-4o", "o3-mini"];

const OPENROUTER_MODEL_SUGGESTIONS = [
  "deepseek/deepseek-v4.1-flash-1214",
  "anthropic/claude-sonnet-4",
  "openai/gpt-4o-mini",
  "google/gemini-2.5-flash",
];

const createDefaultTaskConfig = (): TaskModelConfig => ({
  primary_model_id: null,
  fallback_model_id: null,
  routing_mode: "fallback",
  local_model: {
    model: "qwen2.5:14b",
    context_window: 32768,
    enable_thinking: false,
    reasoning_effort: "medium",
    thinking_budget: null,
  },
  cloud_model: {
    provider: "gemini",
    model: "gemini-3.8-flash",
    context_window: 32768,
    enable_thinking: false,
    reasoning_effort: "medium",
    thinking_budget: null,
  },
  local_test_passed: false,
  local_test_message: null,
  cloud_test_passed: false,
  cloud_test_message: null,
  system_prompt: null,
});

const createDefaultTasksConfig = (): AITasksConfig => ({
  job_parsing: createDefaultTaskConfig(),
  job_matching: createDefaultTaskConfig(),
  cv_generation: createDefaultTaskConfig(),
  cv_refinement: createDefaultTaskConfig(),
  knowledge_base_parsing: createDefaultTaskConfig(),
});

const formatModelsCount = (count: number): string => {
  if (count === 1) return "1 model";
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return `${count} modele`;
  }
  return `${count} modeli`;
};

const formatProviderLabel = (provider: AIModelProviderType): string => {
  if (provider === "ollama") return "Ollama";
  if (provider === "gemini") return "Google Gemini";
  if (provider === "openrouter") return "OpenRouter";
  return "OpenAI";
};

interface ModalTestState {
  success: boolean;
  message: string;
  latencyMs: number | null;
}

export const SettingsView: React.FC = () => {
  const confirm = useConfirm();
  const [settings, setSettings] = useState<AppSettingsRead | null>(null);
  const [models, setModels] = useState<AIModelRead[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const lastSavedSnapshotRef = useRef<string | null>(null);
  const autoSaveInFlightRef = useRef(false);
  const pendingAutoSaveRef = useRef(false);
  const latestAutoSaveRef = useRef<{
    autoParseMode: AppSettingsRead["auto_parse_mode"];
    ollamaBaseUrl: string;
    tasksConfig: AITasksConfig;
    defaultCvPrompt: string;
  }>({
    autoParseMode: "auto_ollama_fallback_api",
    ollamaBaseUrl: "http://host.docker.internal:11434",
    tasksConfig: createDefaultTasksConfig(),
    defaultCvPrompt: "",
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  // Environment & task assignments state
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState("http://host.docker.internal:11434");
  const [autoParseMode, setAutoParseMode] = useState<AppSettingsRead["auto_parse_mode"]>(
    "auto_ollama_fallback_api"
  );
  const [tasksConfig, setTasksConfig] = useState<AITasksConfig>(createDefaultTasksConfig());

  // Per-card quick actions state
  const [testingModelId, setTestingModelId] = useState<string | null>(null);
  const [duplicatingModelId, setDuplicatingModelId] = useState<string | null>(null);
  const [deletingModelId, setDeletingModelId] = useState<string | null>(null);

  // Ollama installed models discovery for modal
  const [ollamaModels, setOllamaModels] = useState<OllamaModelItem[]>([]);
  const [isFetchingOllamaModels, setIsFetchingOllamaModels] = useState(false);
  const [ollamaDiscoveryMessage, setOllamaDiscoveryMessage] = useState<string | null>(null);
  const [ollamaDiscoverySuccess, setOllamaDiscoverySuccess] = useState<boolean | null>(null);

  // Add / Edit Model Modal state
  const [isModelModalOpen, setIsModelModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<AIModelRead | null>(null);
  const [formKind, setFormKind] = useState<AIModelKindType>("cloud");
  const [formProvider, setFormProvider] = useState<AIModelProviderType>("gemini");
  const [formModelId, setFormModelId] = useState("gemini-3.8-flash");
  const [formName, setFormName] = useState("gemini-3.8-flash");
  const [formNameTouched, setFormNameTouched] = useState(false);
  const [formBaseUrl, setFormBaseUrl] = useState("");
  const [formContextWindow, setFormContextWindow] = useState(32768);
  const [formEnableThinking, setFormEnableThinking] = useState(false);
  const [formReasoningEffort, setFormReasoningEffort] =
    useState<ReasoningEffortType>("medium");
  const [formThinkingBudget, setFormThinkingBudget] = useState<string>("");
  const [formConnectionDirty, setFormConnectionDirty] = useState(false);
  const [isModalTesting, setIsModalTesting] = useState(false);
  const [modalTestState, setModalTestState] = useState<ModalTestState | null>(null);
  const [isModalSaving, setIsModalSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const applyLoadedSettings = (
    data: AppSettingsRead,
    preservePromptDraft: boolean = false
  ) => {
    setSettings(data);
    setModels(data.models || []);
    setOllamaBaseUrl(data.ollama_base_url || "http://host.docker.internal:11434");
    setAutoParseMode(data.auto_parse_mode || "auto_ollama_fallback_api");

    const nextTasks = createDefaultTasksConfig();
    if (data.tasks_config) {
      (
        [
          "job_parsing",
          "job_matching",
          "cv_generation",
          "cv_refinement",
          "knowledge_base_parsing",
        ] as AITaskType[]
      ).forEach(
        (key) => {
          if (data.tasks_config[key]) {
            nextTasks[key] = {
              ...nextTasks[key],
              ...data.tasks_config[key],
            };
          }
        }
      );
    }

    setTasksConfig((prev) => {
      if (preservePromptDraft) {
        nextTasks.cv_generation.system_prompt = prev.cv_generation.system_prompt;
      }
      return nextTasks;
    });

    if (!preservePromptDraft) {
      const defPrompt = (data.default_cv_generation_system_prompt || "").trim();
      const rawPrompt = nextTasks.cv_generation.system_prompt;
      const trimmedPrompt = rawPrompt ? rawPrompt.trim() : "";
      const normPrompt =
        !trimmedPrompt || trimmedPrompt === defPrompt ? null : trimmedPrompt;
      lastSavedSnapshotRef.current = JSON.stringify({
        auto_parse_mode: data.auto_parse_mode || "auto_ollama_fallback_api",
        ollama_base_url: (data.ollama_base_url || "http://host.docker.internal:11434").trim(),
        tasks_config: {
          ...nextTasks,
          cv_generation: {
            ...nextTasks.cv_generation,
            system_prompt: normPrompt,
          },
        },
      });
    }
  };

  const fetchSettings = async (showLoader: boolean = true, preservePrompt: boolean = false) => {
    if (showLoader) setIsLoading(true);
    setErrorMessage(null);
    try {
      const data = await api.settings.get();
      applyLoadedSettings(data, preservePrompt);
    } catch (err) {
      console.error("Failed to fetch settings:", err);
      setErrorMessage("Nie udało się pobrać ustawień z serwera.");
    } finally {
      if (showLoader) setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings(true, false);
  }, []);

  const fetchOllamaModels = async (targetBaseUrl?: string) => {
    setIsFetchingOllamaModels(true);
    setOllamaDiscoveryMessage(null);
    try {
      const cleanUrl = (targetBaseUrl ?? ollamaBaseUrl).trim();
      const res = await api.settings.getOllamaModels(cleanUrl || undefined);
      setOllamaDiscoverySuccess(res.success);
      setOllamaDiscoveryMessage(res.message);
      setOllamaModels(res.success ? res.models || [] : []);
    } catch {
      setOllamaDiscoverySuccess(false);
      setOllamaDiscoveryMessage("Nie udało się pobrać listy modeli z serwera Ollama.");
      setOllamaModels([]);
    } finally {
      setIsFetchingOllamaModels(false);
    }
  };

  const showTempBanner = (msg: string) => {
    setActionBanner(msg);
    setTimeout(() => {
      setActionBanner((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const openAddModelModal = () => {
    const defaultId = "gemini-3.8-flash";
    setEditingModel(null);
    setFormKind("cloud");
    setFormProvider("gemini");
    setFormModelId(defaultId);
    setFormName(defaultId);
    setFormNameTouched(false);
    setFormBaseUrl("");
    setFormContextWindow(32768);
    setFormEnableThinking(false);
    setFormReasoningEffort("medium");
    setFormThinkingBudget("");
    setFormConnectionDirty(false);
    setModalTestState(null);
    setModalError(null);
    setIsModelModalOpen(true);
  };

  const openEditModelModal = (model: AIModelRead) => {
    setEditingModel(model);
    setFormKind(model.kind);
    setFormProvider(model.provider);
    setFormModelId(model.model_id);
    setFormName(model.name);
    setFormNameTouched(model.name !== model.model_id);
    setFormBaseUrl(model.base_url || "");
    setFormContextWindow(model.context_window);
    setFormEnableThinking(model.enable_thinking);
    setFormReasoningEffort(model.reasoning_effort);
    setFormThinkingBudget(
      model.thinking_budget !== null && model.thinking_budget !== undefined
        ? String(model.thinking_budget)
        : ""
    );
    setFormConnectionDirty(false);
    setModalTestState(
      model.verification_message
        ? {
            success: model.is_verified,
            message: model.verification_message,
            latencyMs: null,
          }
        : null
    );
    setModalError(null);
    setIsModelModalOpen(true);
    if (model.kind === "local") {
      fetchOllamaModels(model.base_url || ollamaBaseUrl);
    }
  };

  const handleModalKindChange = (nextKind: AIModelKindType) => {
    setFormKind(nextKind);
    setModalTestState(null);
    setFormConnectionDirty(true);
    setModalError(null);

    if (nextKind === "local") {
      setFormProvider("ollama");
      const nextModelId = "qwen2.5:14b";
      setFormModelId(nextModelId);
      if (!formNameTouched) {
        setFormName(nextModelId);
      }
      if (formContextWindow > 131072) {
        setFormContextWindow(32768);
      }
      fetchOllamaModels(formBaseUrl || ollamaBaseUrl);
    } else {
      setFormProvider("gemini");
      const nextModelId = "gemini-3.8-flash";
      setFormModelId(nextModelId);
      if (!formNameTouched) {
        setFormName(nextModelId);
      }
      setFormBaseUrl("");
    }
  };

  const handleModalProviderChange = (nextProvider: AIModelProviderType) => {
    setFormProvider(nextProvider);
    setModalTestState(null);
    setFormConnectionDirty(true);
    setModalError(null);

    const nextModelId =
      nextProvider === "gemini"
        ? "gemini-3.8-flash"
        : nextProvider === "openai"
          ? "gpt-4o-mini"
          : nextProvider === "openrouter"
            ? "deepseek/deepseek-v4.1-flash-1214"
            : "qwen2.5:14b";
    setFormModelId(nextModelId);
    if (!formNameTouched) {
      setFormName(nextModelId);
    }
  };

  const handleModalModelIdChange = (nextId: string) => {
    setFormModelId(nextId);
    setModalTestState(null);
    setFormConnectionDirty(true);
    setModalError(null);
    if (!formNameTouched) {
      setFormName(nextId.slice(0, 100));
    }
  };

  const handleModalBaseUrlChange = (nextUrl: string) => {
    setFormBaseUrl(nextUrl);
    setModalTestState(null);
    setFormConnectionDirty(true);
    setModalError(null);
  };

  const handleRunModalTest = async () => {
    const trimmedId = formModelId.trim();
    if (!trimmedId) {
      setModalError("Podaj identyfikator modelu przed rozpoczęciem testu.");
      return;
    }

    setIsModalTesting(true);
    setModalError(null);
    try {
      const parsedBudget = formThinkingBudget.trim()
        ? Number.parseInt(formThinkingBudget.trim(), 10)
        : null;
      const res = await api.settings.models.test({
        kind: formKind,
        provider: formProvider,
        model_id: trimmedId,
        base_url: formKind === "local" ? formBaseUrl.trim() || null : null,
        context_window: formContextWindow,
        enable_thinking: formEnableThinking,
        reasoning_effort: formReasoningEffort,
        thinking_budget:
          parsedBudget !== null && !Number.isNaN(parsedBudget) ? parsedBudget : null,
      });
      setModalTestState({
        success: res.success,
        message: res.message,
        latencyMs: res.latency_ms,
      });
      if (res.success) {
        setFormConnectionDirty(false);
      }
    } catch (err) {
      setModalTestState({
        success: false,
        message: err instanceof Error ? err.message : "Błąd testowania komunikacji.",
        latencyMs: null,
      });
    } finally {
      setIsModalTesting(false);
    }
  };

  const computeEffectiveVerification = (): {
    isVerified: boolean;
    message: string | null;
  } => {
    if (modalTestState) {
      return {
        isVerified: modalTestState.success,
        message: modalTestState.message,
      };
    }
    if (editingModel && !formConnectionDirty) {
      return {
        isVerified: editingModel.is_verified,
        message: editingModel.verification_message ?? null,
      };
    }
    return { isVerified: false, message: null };
  };

  const handleSaveModelModal = async () => {
    const trimmedId = formModelId.trim();
    if (!trimmedId) {
      setModalError("Identyfikator modelu jest wymagany.");
      return;
    }

    const effectiveName = (formName.trim() || trimmedId).slice(0, 100);
    const parsedBudget = formThinkingBudget.trim()
      ? Number.parseInt(formThinkingBudget.trim(), 10)
      : null;
    const { isVerified, message } = computeEffectiveVerification();

    setIsModalSaving(true);
    setModalError(null);
    try {
      if (editingModel) {
        const updatePayload: AIModelUpdate = {
          name: effectiveName,
          kind: formKind,
          provider: formProvider,
          model_id: trimmedId,
          base_url: formKind === "local" ? formBaseUrl.trim() || null : null,
          context_window: formContextWindow,
          enable_thinking: formEnableThinking,
          reasoning_effort: formReasoningEffort,
          thinking_budget:
            parsedBudget !== null && !Number.isNaN(parsedBudget) ? parsedBudget : null,
          is_verified: isVerified,
          verification_message: message,
        };
        await api.settings.models.update(editingModel.id, updatePayload);
        showTempBanner(`Zaktualizowano model "${effectiveName}".`);
      } else {
        const createPayload: AIModelCreate = {
          name: effectiveName,
          kind: formKind,
          provider: formProvider,
          model_id: trimmedId,
          base_url: formKind === "local" ? formBaseUrl.trim() || null : null,
          context_window: formContextWindow,
          enable_thinking: formEnableThinking,
          reasoning_effort: formReasoningEffort,
          thinking_budget:
            parsedBudget !== null && !Number.isNaN(parsedBudget) ? parsedBudget : null,
          is_verified: isVerified,
          verification_message: message,
        };
        await api.settings.models.create(createPayload);
        showTempBanner(
          isVerified
            ? `Dodano zweryfikowany model "${effectiveName}".`
            : `Dodano niezweryfikowany model "${effectiveName}".`
        );
      }
      setIsModelModalOpen(false);
      await fetchSettings(false, true);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : "Nie udało się zapisać modelu.");
    } finally {
      setIsModalSaving(false);
    }
  };

  const handleTestSavedModel = async (model: AIModelRead) => {
    setTestingModelId(model.id);
    setErrorMessage(null);
    try {
      const res = await api.settings.models.testSaved(model.id);
      if (res.model) {
        setModels((prev) => prev.map((m) => (m.id === model.id ? res.model! : m)));
      } else {
        await fetchSettings(false, true);
      }
      showTempBanner(
        res.success
          ? `Model "${model.name}" zweryfikowany pomyślnie.`
          : `Test modelu "${model.name}" nie powiódł się.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Nie udało się przetestować modelu."
      );
    } finally {
      setTestingModelId(null);
    }
  };

  const handleDuplicateModel = async (model: AIModelRead) => {
    setDuplicatingModelId(model.id);
    setErrorMessage(null);
    try {
      const duplicated = await api.settings.models.duplicate(model.id);
      await fetchSettings(false, true);
      showTempBanner(`Skopiowano model jako "${duplicated.name}".`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Nie udało się skopiować modelu."
      );
    } finally {
      setDuplicatingModelId(null);
    }
  };

  const handleDeleteModel = (
    model: AIModelRead,
    anchorRect?: AnchorRect | null
  ) => {
    void confirm({
      title: "Usunąć model AI?",
      description: `Model „${model.name}” zostanie trwale usunięty z bazy modeli AI.`,
      confirmLabel: "Usuń model",
      cancelLabel: "Anuluj",
      variant: "destructive",
      anchorRect,
      onConfirm: async () => {
        setDeletingModelId(model.id);
        setErrorMessage(null);
        try {
          await api.settings.models.delete(model.id);
          await fetchSettings(false, true);
          showTempBanner(`Usunięto model "${model.name}".`);
        } catch (err) {
          setErrorMessage(
            err instanceof Error ? err.message : "Nie udało się usunąć modelu."
          );
        } finally {
          setDeletingModelId(null);
        }
      },
    });
  };

  const updateTaskAssignment = (
    taskKey: AITaskType,
    field: "primary_model_id" | "fallback_model_id",
    value: string
  ) => {
    const cleanVal = value.trim() || null;
    setTasksConfig((prev) => {
      const current = prev[taskKey];
      const nextPrimary = field === "primary_model_id" ? cleanVal : current.primary_model_id ?? null;
      let nextFallback =
        field === "fallback_model_id" ? cleanVal : current.fallback_model_id ?? null;
      if (nextFallback && nextFallback === nextPrimary) {
        nextFallback = null;
      }
      return {
        ...prev,
        [taskKey]: {
          ...current,
          primary_model_id: nextPrimary,
          fallback_model_id: nextFallback,
        },
      };
    });
  };

  useEffect(() => {
    latestAutoSaveRef.current = {
      autoParseMode,
      ollamaBaseUrl,
      tasksConfig,
      defaultCvPrompt: (settings?.default_cv_generation_system_prompt || "").trim(),
    };
  }, [autoParseMode, ollamaBaseUrl, tasksConfig, settings?.default_cv_generation_system_prompt]);

  const buildNormalizedPayload = (snap: typeof latestAutoSaveRef.current): AppSettingsUpdate => {
    const rawCvPrompt = snap.tasksConfig.cv_generation.system_prompt;
    const trimmedCvPrompt = rawCvPrompt ? rawCvPrompt.trim() : "";
    const normalizedCvPrompt =
      !trimmedCvPrompt || trimmedCvPrompt === snap.defaultCvPrompt ? null : trimmedCvPrompt;

    return {
      auto_parse_mode: snap.autoParseMode,
      ollama_base_url: snap.ollamaBaseUrl.trim() || "http://host.docker.internal:11434",
      tasks_config: {
        ...snap.tasksConfig,
        cv_generation: {
          ...snap.tasksConfig.cv_generation,
          system_prompt: normalizedCvPrompt,
        },
      },
    };
  };

  const performAutoSave = useCallback(async () => {
    if (autoSaveInFlightRef.current) {
      pendingAutoSaveRef.current = true;
      return;
    }

    const payload = buildNormalizedPayload(latestAutoSaveRef.current);
    const payloadJson = JSON.stringify(payload);
    if (payloadJson === lastSavedSnapshotRef.current) {
      return;
    }

    autoSaveInFlightRef.current = true;
    pendingAutoSaveRef.current = false;
    setAutoSaveStatus("saving");
    setErrorMessage(null);

    try {
      const updated = await api.settings.update(payload);
      lastSavedSnapshotRef.current = payloadJson;
      setSettings(updated);
      if (!pendingAutoSaveRef.current) {
        setAutoSaveStatus("saved");
      }
    } catch (err: unknown) {
      console.error("Failed to auto-save settings:", err);
      setAutoSaveStatus("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Nie udało się automatycznie zapisać ustawień."
      );
    } finally {
      autoSaveInFlightRef.current = false;
      if (pendingAutoSaveRef.current) {
        pendingAutoSaveRef.current = false;
        void performAutoSave();
      }
    }
  }, []);

  useEffect(() => {
    if (isLoading || lastSavedSnapshotRef.current === null) return;
    const currentJson = JSON.stringify(
      buildNormalizedPayload({
        autoParseMode,
        ollamaBaseUrl,
        tasksConfig,
        defaultCvPrompt: (settings?.default_cv_generation_system_prompt || "").trim(),
      })
    );
    if (currentJson === lastSavedSnapshotRef.current) return;

    const timer = setTimeout(() => {
      void performAutoSave();
    }, 600);
    return () => clearTimeout(timer);
  }, [
    isLoading,
    autoParseMode,
    ollamaBaseUrl,
    tasksConfig,
    settings?.default_cv_generation_system_prompt,
    performAutoSave,
  ]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center p-16 bg-white rounded-2xl border border-slate-200/80 shadow-none dark:border-transparent dark:bg-neutral-900">
        <div className="animate-spin rounded-full h-9 w-9 border-2 border-brand-600 dark:border-brand-400 border-t-transparent" />
        <p className="mt-4 text-sm text-slate-600 dark:text-neutral-300 font-medium">
          Wczytywanie bazy modeli i ustawień AI...
        </p>
      </div>
    );
  }

  const defaultCvPromptText = settings?.default_cv_generation_system_prompt || "";
  const currentCvPromptValue =
    tasksConfig.cv_generation.system_prompt ?? defaultCvPromptText;
  const isCvPromptModified =
    tasksConfig.cv_generation.system_prompt !== null &&
    tasksConfig.cv_generation.system_prompt !== undefined &&
    tasksConfig.cv_generation.system_prompt.trim() !== "" &&
    tasksConfig.cv_generation.system_prompt.trim() !== defaultCvPromptText.trim();

  const contextPresets =
    formKind === "local" ? LOCAL_CONTEXT_PRESETS : CLOUD_CONTEXT_PRESETS;
  const modalEffectiveStatus = computeEffectiveVerification();

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-neutral-800">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-brand-50 text-brand-600 dark:bg-neutral-800 dark:text-brand-400 shrink-0">
            <Layers className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Baza modeli i ustawienia AI
            </h2>
            <p className="text-sm text-slate-500 dark:text-neutral-400 mt-1">
              Dodaj modele chmurowe lub lokalne do jednej bazy, a następnie przypisz je do
              akcji w aplikacji.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {autoSaveStatus === "saving" && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 dark:text-brand-400 bg-brand-50 dark:bg-brand-950/40 px-3 py-1.5 rounded-full border-2 border-brand-200 dark:border-brand-800 whitespace-nowrap">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Zapisywanie...
            </span>
          )}
          {autoSaveStatus === "saved" && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-full border border-emerald-200 dark:bg-neutral-950 dark:border-transparent dark:text-emerald-400 whitespace-nowrap">
              <Check className="h-3.5 w-3.5" />
              Zapisano automatycznie
            </span>
          )}
          {autoSaveStatus === "error" && (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => void performAutoSave()}
              className="text-xs font-semibold rounded-xl shadow-none whitespace-nowrap"
            >
              <AlertCircle className="h-3.5 w-3.5 mr-1.5" />
              Ponów zapis
            </Button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2.5 text-sm text-rose-800 dark:bg-rose-950/40 dark:border-rose-900/60 dark:text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          <span>{errorMessage}</span>
        </div>
      )}

      {actionBanner && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-xs sm:text-sm font-medium text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900/60 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{actionBanner}</span>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SECTION 1: Model Database (Baza modeli AI)                            */}
      {/* ===================================================================== */}
      <section className="space-y-3 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-brand-600 dark:text-brand-400 shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-lg text-slate-900 dark:text-white tracking-tight">
                  Baza modeli AI
                </h3>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-neutral-800 dark:text-neutral-300">
                  {formatModelsCount(models.length)}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
                Zdefiniuj dostępne modele lokalne (Ollama) i chmurowe (Gemini / OpenAI / OpenRouter).
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={openAddModelModal}
            className="text-xs font-semibold rounded-xl shadow-none self-start sm:self-auto"
          >
            <Plus className="h-4 w-4 mr-1" />
            Dodaj model
          </Button>
        </div>

        {models.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-center space-y-3">
            <div className="mx-auto w-11 h-11 rounded-2xl bg-brand-50 dark:bg-neutral-800 flex items-center justify-center text-brand-600 dark:text-brand-400">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <p className="text-sm font-semibold text-slate-900 dark:text-neutral-100">
                Baza modeli jest jeszcze pusta
              </p>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Dodaj pierwszy model chmurowy lub lokalny. Jeśli w bazie będzie jeden
                model, zostanie automatycznie przypisany do wszystkich akcji w aplikacji.
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={openAddModelModal}
              className="text-xs font-semibold rounded-xl shadow-none"
            >
              <Plus className="h-4 w-4 mr-1" />
              Dodaj pierwszy model
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {models.map((model) => {
              const isLocal = model.kind === "local";
              const isTesting = testingModelId === model.id;
              const isDuplicating = duplicatingModelId === model.id;
              const isDeleting = deletingModelId === model.id;
              const usedInTasks = AI_TASKS.filter(
                (t) =>
                  tasksConfig[t.key].primary_model_id === model.id ||
                  tasksConfig[t.key].fallback_model_id === model.id
              ).map((t) => t.badge);

              return (
                <div
                  key={model.id}
                  className="p-5 sm:p-6 rounded-2xl border border-slate-200/80 bg-white dark:border-transparent dark:bg-neutral-900 kf-panel-glow shadow-none transition-colors"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white break-all">
                          {isLocal ? (
                            <Cpu className="h-4 w-4 text-brand-600 dark:text-brand-400 shrink-0" />
                          ) : (
                            <Cloud className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
                          )}
                          {model.name}
                        </span>

                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            isLocal
                              ? "bg-brand-50 text-brand-700 border border-brand-200 dark:bg-brand-950/50 dark:border-brand-900/60 dark:text-brand-300"
                              : "bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/50 dark:border-sky-900/60 dark:text-sky-300"
                          }`}
                        >
                          {isLocal ? "Lokalny" : "Chmura"} •{" "}
                          {formatProviderLabel(model.provider)}
                        </span>

                        {model.is_verified ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:border-emerald-900/60 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            Zweryfikowany
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:border-amber-900/60 dark:text-amber-300">
                            <AlertCircle className="h-3 w-3" />
                            Niezweryfikowany
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-neutral-400">
                        {model.name !== model.model_id && (
                          <span className="font-mono text-[11px] text-slate-600 dark:text-neutral-300">
                            ID: {model.model_id}
                          </span>
                        )}
                        <span>
                          Kontekst: {model.context_window.toLocaleString("pl-PL")} tok.
                        </span>
                        <span>
                          Tryb namysłu:{" "}
                          {model.enable_thinking
                            ? `Włączony (${model.reasoning_effort})`
                            : "Wyłączony"}
                        </span>
                        {isLocal && model.base_url && (
                          <span className="font-mono text-[11px]">
                            URL: {model.base_url}
                          </span>
                        )}
                        {usedInTasks.length > 0 && (
                          <span className="text-brand-600 dark:text-brand-400 font-medium">
                            Aktywny w: {usedInTasks.join(", ")}
                          </span>
                        )}
                      </div>

                      {model.verification_message && (
                        <p
                          className={`text-[11px] leading-relaxed ${
                            model.is_verified
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-rose-700 dark:text-rose-400"
                          }`}
                        >
                          {model.verification_message}
                        </p>
                      )}
                    </div>

                    {/* Action buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => handleTestSavedModel(model)}
                        isLoading={isTesting}
                        className="text-xs px-2.5 py-1.5"
                        title="Przetestuj komunikację z tym modelem"
                      >
                        <Zap className="h-3.5 w-3.5 mr-1 text-amber-500" />
                        Testuj
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditModelModal(model)}
                        className="text-xs px-2.5 py-1.5"
                        title="Edytuj nazwę i parametry modelu"
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1" />
                        Edytuj
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => handleDuplicateModel(model)}
                        isLoading={isDuplicating}
                        className="text-xs px-2.5 py-1.5"
                        title="Utwórz kopię modelu"
                      >
                        <Copy className="h-3.5 w-3.5 mr-1" />
                        Kopiuj
                      </Button>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={(e) =>
                          handleDeleteModel(model, toAnchorRect(e.currentTarget))
                        }
                        isLoading={isDeleting}
                        className="text-xs px-2.5 py-1.5 text-rose-600 hover:text-rose-700 dark:text-rose-400"
                        title="Usuń model z bazy"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ===================================================================== */}
      {/* SECTION 2: Task Assignments (Przypisanie modeli do akcji)             */}
      {/* ===================================================================== */}
      <section className="space-y-3 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-brand-600 dark:text-brand-400 shrink-0" />
            <div>
              <h3 className="font-bold text-lg text-slate-900 dark:text-white tracking-tight">
                Przypisanie modeli do akcji
              </h3>
              <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
                Wybierz z bazy model główny oraz opcjonalny model zapasowy dla każdej funkcji.
              </p>
            </div>
          </div>
        </div>

        {models.length === 1 && (
          <div className="p-3 rounded-xl bg-brand-50/70 border border-brand-200/80 flex items-center gap-2.5 text-xs text-brand-900 dark:bg-brand-950/30 dark:border-brand-900/50 dark:text-brand-200">
            <Info className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />
            <span>
              W bazie znajduje się jeden model (<strong>{models[0].name}</strong>) — jest
              on domyślnie przypisany do wszystkich poniższych akcji.
            </span>
          </div>
        )}

        <div className="space-y-3">
          {AI_TASKS.map((taskMeta) => {
            const Icon = taskMeta.icon;
            const taskCfg = tasksConfig[taskMeta.key];
            const selectedPrimaryId = taskCfg.primary_model_id || "";
            const selectedFallbackId = taskCfg.fallback_model_id || "";

            return (
              <div
                key={taskMeta.key}
                className="p-5 sm:p-6 rounded-2xl border border-slate-200/80 bg-white dark:border-transparent dark:bg-neutral-900 kf-panel-glow shadow-none space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <Icon className="h-4 w-4 text-brand-600 dark:text-brand-400 mt-1 shrink-0" />
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                        {taskMeta.title}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-neutral-400">
                        {taskMeta.description}
                      </p>
                    </div>
                  </div>

                  {taskMeta.key === "job_parsing" && (
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-neutral-300 cursor-pointer shrink-0 select-none">
                      <input
                        type="checkbox"
                        checked={autoParseMode !== "manual"}
                        onChange={(e) => {
                          setAutoParseMode(
                            e.target.checked ? "auto_ollama_fallback_api" : "manual"
                          );
                        }}
                        className="rounded border-slate-300 dark:border-neutral-700 text-brand-600 focus:ring-brand-500 h-4 w-4"
                      />
                      <span>Automatyczne parsowanie po zapisaniu</span>
                    </label>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Select
                    label="Model główny"
                    value={selectedPrimaryId}
                    onChange={(e) =>
                      updateTaskAssignment(
                        taskMeta.key,
                        "primary_model_id",
                        e.target.value
                      )
                    }
                    disabled={models.length === 0}
                  >
                    <option value="">
                      {models.length === 0
                        ? "Brak modeli w bazie — dodaj model powyżej"
                        : "— Wybierz model główny —"}
                    </option>
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                        {m.name !== m.model_id ? ` (${m.model_id})` : ""} —{" "}
                        {m.kind === "local" ? "Lokalny" : "Chmura"} •{" "}
                        {m.is_verified ? "Zweryfikowany" : "Niezweryfikowany"}
                      </option>
                    ))}
                  </Select>

                  <Select
                    label="Model zapasowy (opcjonalnie)"
                    value={selectedFallbackId}
                    onChange={(e) =>
                      updateTaskAssignment(
                        taskMeta.key,
                        "fallback_model_id",
                        e.target.value
                      )
                    }
                    disabled={models.length < 2}
                  >
                    <option value="">Brak (bez modelu zapasowego)</option>
                    {models
                      .filter((m) => m.id !== selectedPrimaryId)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} — {m.kind === "local" ? "Lokalny" : "Chmura"} •{" "}
                          {m.is_verified ? "Zweryfikowany" : "Niezweryfikowany"}
                        </option>
                      ))}
                  </Select>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 3: Global Connection Environment & CV System Prompt           */}
      {/* ===================================================================== */}
      <section className="space-y-3 pt-2">
        <div className="flex items-center gap-2.5 px-1">
          <Server className="h-5 w-5 text-brand-600 dark:text-brand-400 shrink-0" />
          <div>
            <h3 className="font-bold text-lg text-slate-900 dark:text-white tracking-tight">
              Środowisko Ollama i klucze API (.env)
            </h3>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              Domyślny adres lokalnej instancji Ollama oraz status kluczy wczytanych z pliku
              .env
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-none dark:border-transparent dark:bg-neutral-900 kf-panel-glow">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-end">
            <Input
              label="Domyślny adres instancji Ollama (Base URL)"
              value={ollamaBaseUrl}
              onChange={(e) => {
                setOllamaBaseUrl(e.target.value);
              }}
              placeholder="http://host.docker.internal:11434"
              helperText="Używany przez modele lokalne, które nie mają nadpisanego własnego URL."
            />

            <div className="space-y-2 pb-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-neutral-300">
              <Lock className="h-3.5 w-3.5 text-slate-500" />
              Status kluczy API w pliku .env
            </div>
            <div className="flex flex-wrap gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                  settings?.has_gemini_api_key
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900/60 dark:text-emerald-300"
                    : "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/60 dark:text-rose-300"
                }`}
              >
                {settings?.has_gemini_api_key ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                GEMINI_API_KEY
              </span>

              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                  settings?.has_openai_api_key
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900/60 dark:text-emerald-300"
                    : "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/60 dark:text-rose-300"
                }`}
              >
                {settings?.has_openai_api_key ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                OPENAI_API_KEY
              </span>

              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
                  settings?.has_openrouter_api_key
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900/60 dark:text-emerald-300"
                    : "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/60 dark:text-rose-300"
                }`}
              >
                {settings?.has_openrouter_api_key ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                OPENROUTER_API_KEY
              </span>
            </div>
          </div>
        </div>
        </div>
      </section>

      {/* Dedicated CV Generation System Prompt Editor Card */}
      <section className="space-y-3 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1">
          <div className="flex items-start sm:items-center gap-2.5">
            <ScrollText className="h-5 w-5 text-brand-600 dark:text-brand-400 shrink-0" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-lg text-slate-900 dark:text-neutral-100 tracking-tight">
                  Prompt systemowy — Generowanie CV pod ofertę
                </h3>
                {isCvPromptModified ? (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-50 text-brand-700 border border-brand-200 dark:bg-neutral-950 dark:border-transparent dark:text-brand-300">
                    Zmodyfikowany
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 dark:bg-neutral-950 dark:border-transparent dark:text-neutral-300">
                    Domyślny
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
                Główny zestaw reguł i persony dla modelu AI podczas tworzenia dedykowanego CV
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!isCvPromptModified}
            onClick={() =>
              setTasksConfig((prev) => ({
                ...prev,
                cv_generation: {
                  ...prev.cv_generation,
                  system_prompt: null,
                },
              }))
            }
            className="text-xs shrink-0 self-start sm:self-auto"
          >
            <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
            Przywróć domyślny prompt
          </Button>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-none dark:border-transparent dark:bg-neutral-900 kf-panel-glow space-y-3">
          <Textarea
            id="cv-generation-system-prompt"
            rows={10}
            maxLength={12000}
            value={currentCvPromptValue}
            onChange={(e) => {
              const nextVal = e.target.value;
              setTasksConfig((prev) => ({
                ...prev,
                cv_generation: {
                  ...prev.cv_generation,
                  system_prompt: nextVal,
                },
              }));
            }}
            placeholder="Wpisz własny prompt systemowy dla generowania CV..."
            className="font-mono text-xs leading-relaxed"
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <p className="text-[11px] text-slate-500 dark:text-neutral-400 flex items-start gap-1.5 leading-relaxed">
              <Info className="h-3.5 w-3.5 text-brand-500 dark:text-brand-400 shrink-0 mt-0.5" />
              <span>
                Struktura wyjściowa JSON oraz zabezpieczenia przed halucynacjami
                (anti-hallucination guardrails) są automatycznie utrzymywane przez backend.
              </span>
            </p>
            <span className="font-mono text-[11px] font-medium text-slate-500 dark:text-neutral-400 shrink-0 self-end sm:self-auto">
              {currentCvPromptValue.length.toLocaleString("pl-PL")} / 12 000 znaków
            </span>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* Add / Edit AI Model Modal                                             */}
      {/* ===================================================================== */}
      <Modal
        isOpen={isModelModalOpen}
        onClose={() => !isModalSaving && setIsModelModalOpen(false)}
        title={editingModel ? `Edytuj model: ${editingModel.name}` : "Dodaj nowy model AI"}
        description="Skonfiguruj model chmurowy lub lokalny. Możesz przetestować komunikację przed zapisem lub zapisać model bez weryfikacji."
        maxWidth="2xl"
      >
        <div className="space-y-5">
          {modalError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs text-rose-800 dark:bg-rose-950/50 dark:border-rose-900/60 dark:text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{modalError}</span>
            </div>
          )}

          {/* Model Kind Switch */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-neutral-300">
              Typ modelu
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleModalKindChange("cloud")}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-2.5 ${
                  formKind === "cloud"
                    ? "bg-sky-50 border-sky-400 text-sky-900 dark:bg-sky-950/40 dark:border-sky-500 dark:text-sky-100"
                    : "bg-slate-50/70 border-slate-200 text-slate-600 hover:border-slate-300 dark:bg-neutral-950 dark:border-neutral-800 dark:text-neutral-300"
                }`}
              >
                <Cloud className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                <div>
                  <div className="text-xs font-bold">Model chmurowy (API)</div>
                  <div className="text-[11px] opacity-75">Google Gemini, OpenAI lub OpenRouter</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleModalKindChange("local")}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-2.5 ${
                  formKind === "local"
                    ? "bg-brand-50 border-brand-400 text-brand-900 dark:bg-brand-950/40 dark:border-brand-500 dark:text-brand-100"
                    : "bg-slate-50/70 border-slate-200 text-slate-600 hover:border-slate-300 dark:bg-neutral-950 dark:border-neutral-800 dark:text-neutral-300"
                }`}
              >
                <Cpu className="h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />
                <div>
                  <div className="text-xs font-bold">Model lokalny (Ollama)</div>
                  <div className="text-[11px] opacity-75">Uruchamiany lokalnie</div>
                </div>
              </button>
            </div>
          </div>

          {/* Provider + Model Identifier */}
          {formKind === "cloud" ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label="Dostawca chmurowy"
                  value={formProvider}
                  onChange={(e) =>
                    handleModalProviderChange(e.target.value as AIModelProviderType)
                  }
                >
                  <option value="gemini">Google Gemini (GEMINI_API_KEY)</option>
                  <option value="openai">OpenAI (OPENAI_API_KEY)</option>
                  <option value="openrouter">OpenRouter (OPENROUTER_API_KEY)</option>
                </Select>

                <Input
                  label="Identyfikator modelu"
                  value={formModelId}
                  onChange={(e) => handleModalModelIdChange(e.target.value)}
                  placeholder={
                    formProvider === "gemini"
                      ? "np. gemini-3.8-flash"
                      : formProvider === "openrouter"
                        ? "np. deepseek/deepseek-v4.1-flash-1214"
                        : "np. gpt-4o-mini"
                  }
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500 dark:text-neutral-400 mr-1">
                  Podpowiedzi:
                </span>
                {(formProvider === "gemini"
                  ? GEMINI_MODEL_SUGGESTIONS
                  : formProvider === "openrouter"
                    ? OPENROUTER_MODEL_SUGGESTIONS
                    : OPENAI_MODEL_SUGGESTIONS
                ).map((sug) => (
                  <button
                    key={sug}
                    type="button"
                    onClick={() => handleModalModelIdChange(sug)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-mono border cursor-pointer transition-colors ${
                      formModelId === sug
                        ? "bg-sky-100 border-sky-300 text-sky-800 dark:bg-sky-900/50 dark:border-sky-700 dark:text-sky-200"
                        : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 dark:bg-neutral-950 dark:border-neutral-800 dark:text-neutral-400"
                    }`}
                  >
                    {sug}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-neutral-300">
                    Zainstalowane modele Ollama
                  </label>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => fetchOllamaModels(formBaseUrl || ollamaBaseUrl)}
                    isLoading={isFetchingOllamaModels}
                    className="text-[11px] px-2.5 py-1"
                  >
                    <RefreshCw className="h-3 w-3 mr-1" />
                    Wykryj modele
                  </Button>
                </div>

                {ollamaModels.length > 0 && (
                  <Select
                    value={
                      ollamaModels.some((m) => m.name === formModelId) ? formModelId : ""
                    }
                    onChange={(e) => {
                      if (e.target.value) handleModalModelIdChange(e.target.value);
                    }}
                  >
                    <option value="">— Wybierz z wykrytych modeli —</option>
                    {ollamaModels.map((m) => (
                      <option key={m.name} value={m.name}>
                        {m.name}
                        {m.parameter_size ? ` (${m.parameter_size})` : ""}
                        {m.quantization_level ? ` [${m.quantization_level}]` : ""}
                      </option>
                    ))}
                  </Select>
                )}

                {ollamaDiscoveryMessage && (
                  <p
                    className={`text-[11px] ${
                      ollamaDiscoverySuccess
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-amber-700 dark:text-amber-400"
                    }`}
                  >
                    {ollamaDiscoveryMessage}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Identyfikator modelu (Ollama)"
                  value={formModelId}
                  onChange={(e) => handleModalModelIdChange(e.target.value)}
                  placeholder="np. qwen2.5:14b"
                />

                <Input
                  label="Własny adres Ollama (opcjonalnie)"
                  value={formBaseUrl}
                  onChange={(e) => handleModalBaseUrlChange(e.target.value)}
                  placeholder={ollamaBaseUrl}
                  helperText="Puste = domyślny URL z ustawień środowiska."
                />
              </div>
            </div>
          )}

          {/* Custom Display Name */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label
                htmlFor="ai-model-custom-name"
                className="text-xs font-semibold text-slate-700 dark:text-neutral-300"
              >
                Własna nazwa w bazie modeli
              </label>
              <span className="font-mono text-[11px] text-slate-500 dark:text-neutral-400">
                {formName.length} / 100
              </span>
            </div>
            <Input
              id="ai-model-custom-name"
              maxLength={100}
              value={formName}
              onChange={(e) => {
                setFormNameTouched(true);
                setFormName(e.target.value.slice(0, 100));
              }}
              placeholder={formModelId || "Nazwa modelu"}
              helperText="Domyślnie jest to identyfikator modelu. Możesz ustawić dowolną nazwę (maks. 100 znaków)."
            />
          </div>

          {/* Context Window & Thinking Settings */}
          <div className="p-4 rounded-xl bg-slate-50/70 dark:bg-neutral-950 border border-slate-200/80 dark:border-transparent space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-neutral-300">
                  Okno kontekstowe (tokeny)
                </span>
                <span className="font-mono font-bold text-brand-600 dark:text-brand-400">
                  {formContextWindow.toLocaleString("pl-PL")} tok.
                </span>
              </div>
              <input
                type="range"
                min={2048}
                max={formKind === "local" ? 131072 : 200000}
                step={2048}
                value={Math.min(
                  formContextWindow,
                  formKind === "local" ? 131072 : 200000
                )}
                onChange={(e) =>
                  setFormContextWindow(Number.parseInt(e.target.value, 10) || 32768)
                }
                className="w-full h-1.5 bg-slate-200 dark:bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-brand-600"
              />
              <div className="flex flex-wrap gap-1.5">
                {contextPresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setFormContextWindow(preset)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-mono border cursor-pointer ${
                      formContextWindow === preset
                        ? "bg-brand-100 border-brand-300 text-brand-800 dark:bg-brand-900/50 dark:border-brand-700 dark:text-brand-200"
                        : "bg-white border-slate-200 text-slate-600 dark:bg-neutral-900 dark:border-neutral-800 dark:text-neutral-400"
                    }`}
                  >
                    {preset >= 1000 ? `${preset / 1000}k` : preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200/70 dark:border-neutral-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-neutral-300">
                  Tryb myślenia (Reasoning)
                </span>
                <div className="inline-flex rounded-xl border border-slate-200 dark:border-transparent p-0.5 bg-white dark:bg-neutral-900 text-xs font-medium self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setFormEnableThinking(false)}
                    className={`px-3 py-1 rounded-lg flex items-center gap-1.5 cursor-pointer ${
                      !formEnableThinking
                        ? "bg-amber-500 text-white font-semibold"
                        : "text-slate-500 dark:text-neutral-400"
                    }`}
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Wyłączony
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormEnableThinking(true)}
                    className={`px-3 py-1 rounded-lg flex items-center gap-1.5 cursor-pointer ${
                      formEnableThinking
                        ? "bg-brand-600 text-white font-semibold"
                        : "text-slate-500 dark:text-neutral-400"
                    }`}
                  >
                    <Brain className="h-3.5 w-3.5" />
                    Włączony
                  </button>
                </div>
              </div>

              {formEnableThinking && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="Poziom wysiłku"
                    value={formReasoningEffort}
                    onChange={(e) =>
                      setFormReasoningEffort(e.target.value as ReasoningEffortType)
                    }
                  >
                    <option value="low">Low (szybki)</option>
                    <option value="medium">Medium (zbalansowany)</option>
                    <option value="high">High (głęboka analiza)</option>
                  </Select>

                  <Input
                    label="Budżet tokenów (opcjonalnie)"
                    type="number"
                    min={0}
                    value={formThinkingBudget}
                    onChange={(e) => setFormThinkingBudget(e.target.value)}
                    placeholder="Domyślny"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Connectivity Probe inside Modal */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleRunModalTest}
                isLoading={isModalTesting}
                className="text-xs font-semibold"
              >
                <Zap className="h-3.5 w-3.5 mr-1.5 text-amber-500" />
                Przetestuj komunikację
              </Button>

              <span className="text-xs text-slate-500 dark:text-neutral-400">
                Status przy zapisie:{" "}
                <strong
                  className={
                    modalEffectiveStatus.isVerified
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-amber-700 dark:text-amber-400"
                  }
                >
                  {modalEffectiveStatus.isVerified
                    ? "Zweryfikowany"
                    : "Niezweryfikowany"}
                </strong>
              </span>
            </div>

            {modalTestState && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                  modalTestState.success
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-900/60 dark:text-emerald-300"
                    : "bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-950/40 dark:border-rose-900/60 dark:text-rose-300"
                }`}
              >
                <div className="flex items-start gap-2">
                  {modalTestState.success ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
                  )}
                  <span className="leading-relaxed">{modalTestState.message}</span>
                </div>
                {modalTestState.latencyMs !== null && (
                  <span className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-neutral-900 font-mono text-[10px] border border-slate-200 dark:border-neutral-800">
                    <Clock className="h-3 w-3" />
                    {Math.round(modalTestState.latencyMs)} ms
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Modal Footer */}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-neutral-800">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsModelModalOpen(false)}
              disabled={isModalSaving}
            >
              Anuluj
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={handleSaveModelModal}
              isLoading={isModalSaving}
            >
              <Save className="h-4 w-4 mr-1.5" />
              {editingModel
                ? modalEffectiveStatus.isVerified
                  ? "Zapisz jako zweryfikowany"
                  : "Zapisz jako niezweryfikowany"
                : modalEffectiveStatus.isVerified
                  ? "Dodaj jako zweryfikowany"
                  : "Dodaj bez weryfikacji"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
