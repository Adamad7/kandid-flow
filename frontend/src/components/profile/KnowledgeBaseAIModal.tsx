import React, { useState, useEffect, useRef } from "react";
import {
  Sparkles,
  Brain,
  Zap,
  AlertCircle,
  GitMerge,
  Replace,
  Sliders,
  Upload,
  FileText,
  X,
  AlertTriangle,
} from "lucide-react";
import { api } from "../../lib/api";
import type {
  AppSettingsRead,
  CandidateAIFillFileOptions,
  CandidateProfileRead,
  LLMProviderType,
  TaskModelConfig,
} from "../../types";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { Textarea } from "../ui/Textarea";
import { Modal } from "../ui/Modal";

const CONTEXT_WINDOW_PRESETS = [
  { label: "16 384 (16k)", value: 16384 },
  { label: "32 768 (32k - domyślne)", value: 32768 },
  { label: "65 536 (64k)", value: 65536 },
  { label: "131 072 (128k)", value: 131072 },
];

const MAX_FILE_SIZE_BYTES = 1_048_576; // 1 MB
const MIN_TEXT_LENGTH = 5;
const MAX_TEXT_LENGTH = 200_000;
const MIN_CONTEXT_WINDOW = 2048;
const MAX_CONTEXT_WINDOW = 262_144;

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  return `${kb.toFixed(1).replace(".", ",")} KB`;
}

function getActiveModelConfig(
  settingsData: AppSettingsRead | null | undefined,
  taskConfig: TaskModelConfig | undefined,
  engine: string
): { enable_thinking: boolean; context_window: number } | undefined {
  const models = settingsData?.models || [];
  if (engine.startsWith("model:")) {
    const found = models.find((m) => m.id === engine.slice("model:".length));
    if (found) return found;
  }
  if (engine === "local") return taskConfig?.local_model;
  if (engine === "api") return taskConfig?.cloud_model;

  if (taskConfig?.primary_model_id) {
    const primary = models.find((m) => m.id === taskConfig.primary_model_id);
    if (primary) return primary;
  }
  if (models.length === 1) return models[0];
  if (!taskConfig) return undefined;
  return taskConfig.routing_mode === "cloud"
    ? taskConfig.cloud_model
    : taskConfig.local_model;
}

interface KnowledgeBaseAIModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (updatedProfile: CandidateProfileRead) => void;
}

export const KnowledgeBaseAIModal: React.FC<KnowledgeBaseAIModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [text, setText] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loadedFileText, setLoadedFileText] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [llmEngine, setLlmEngine] = useState<string>("default");
  const [useDefaultApiKey, setUseDefaultApiKey] = useState(true);
  const [customApiKey, setCustomApiKey] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [enableThinking, setEnableThinking] = useState(true);
  const [contextWindow, setContextWindow] = useState<number>(32768);
  const [mode, setMode] = useState<"merge" | "replace">("merge");

  const [settings, setSettings] = useState<AppSettingsRead | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasModifiedThinkingRef = useRef(false);
  const hasModifiedContextRef = useRef(false);
  const llmEngineRef = useRef(llmEngine);
  llmEngineRef.current = llmEngine;

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    hasModifiedThinkingRef.current = false;
    hasModifiedContextRef.current = false;

    api.settings
      .get()
      .then((data) => {
        if (cancelled) return;
        setSettings(data);
        const taskConfig = data.tasks_config?.knowledge_base_parsing;
        const activeConfig = getActiveModelConfig(data, taskConfig, llmEngineRef.current);
        if (activeConfig) {
          if (!hasModifiedThinkingRef.current) {
            setEnableThinking(activeConfig.enable_thinking);
          }
          if (!hasModifiedContextRef.current) {
            setContextWindow(activeConfig.context_window);
          }
        }
      })
      .catch(() => {
        // Ignore settings fetch failure silently and retain sensible defaults
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const resetFormState = () => {
    setText("");
    setSelectedFile(null);
    setLoadedFileText(null);
    setIsDragging(false);
    setErrorMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleClose = () => {
    if (!isAnalyzing) {
      resetFormState();
      onClose();
    }
  };

  const handleEngineChange = (nextEngine: string) => {
    setLlmEngine(nextEngine);
    const taskConfig = settings?.tasks_config?.knowledge_base_parsing;
    const nextConfig = getActiveModelConfig(settings, taskConfig, nextEngine);
    if (nextConfig) {
      if (!hasModifiedThinkingRef.current) {
        setEnableThinking(nextConfig.enable_thinking);
      }
      if (!hasModifiedContextRef.current) {
        setContextWindow(nextConfig.context_window);
      }
    }
  };

  const processSelectedFile = async (file: File) => {
    if (!/\.(txt|md)$/i.test(file.name)) {
      setErrorMessage(
        "Obsługiwane są wyłącznie pliki tekstowe (.txt) oraz Markdown (.md)."
      );
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setErrorMessage("Maksymalny dopuszczalny rozmiar pliku to 1 MB.");
      return;
    }

    try {
      const content = await file.text();
      if (content.includes("\u0000")) {
        setErrorMessage(
          "Wybrany plik zawiera niedozwolone znaki binarne i nie jest poprawnym plikiem tekstowym."
        );
        return;
      }

      if (content.trim().length < MIN_TEXT_LENGTH) {
        setErrorMessage(
          "Wybrany plik jest pusty lub zawiera zbyt mało tekstu (minimum 5 znaków)."
        );
        return;
      }

      setErrorMessage(null);
      setSelectedFile(file);
      setLoadedFileText(content);
      setText(content);
    } catch {
      setErrorMessage("Nie udało się odczytać zawartości wybranego pliku.");
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      await processSelectedFile(file);
    }
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) {
      return;
    }
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processSelectedFile(file);
    }
  };

  const handleRemoveFile = () => {
    setSelectedFile(null);
    setLoadedFileText(null);
    setText("");
    setErrorMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async () => {
    const trimmedText = text.trim();
    if (!trimmedText || trimmedText.length < MIN_TEXT_LENGTH) {
      setErrorMessage("Wprowadź tekst o długości minimum 5 znaków.");
      return;
    }

    if (trimmedText.length > MAX_TEXT_LENGTH) {
      setErrorMessage("Tekst przekracza maksymalny limit 200 000 znaków.");
      return;
    }

    if (
      !Number.isInteger(contextWindow) ||
      contextWindow < MIN_CONTEXT_WINDOW ||
      contextWindow > MAX_CONTEXT_WINDOW
    ) {
      setErrorMessage(
        "Rozmiar okna kontekstowego musi mieścić się w zakresie od 2 048 do 262 144 tokenów."
      );
      return;
    }

    try {
      setIsAnalyzing(true);
      setErrorMessage(null);

      let providerValue: LLMProviderType = "default";
      let selectedAiModelId: string | null = null;
      if (llmEngine.startsWith("model:")) {
        selectedAiModelId = llmEngine.slice("model:".length);
      } else if (llmEngine === "local") {
        providerValue = "ollama";
      } else if (llmEngine === "api") {
        const trimmedKey = customApiKey.trim();
        if (!useDefaultApiKey && trimmedKey) {
          providerValue = trimmedKey.startsWith("sk-") ? "openai" : "gemini";
        } else {
          providerValue = "api";
        }
      }

      const commonOptions: CandidateAIFillFileOptions = {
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
        context_window: contextWindow,
        mode,
        ai_model_id: selectedAiModelId,
      };

      const isUnmodifiedFile =
        selectedFile !== null && loadedFileText !== null && text === loadedFileText;

      const updatedProfile = isUnmodifiedFile
        ? await api.candidate.aiFillFile(selectedFile, commonOptions)
        : await api.candidate.aiFill({
            text: trimmedText,
            ...commonOptions,
          });

      resetFormState();
      onSuccess(updatedProfile);
      onClose();
    } catch (err: unknown) {
      const error = err as Error;
      setErrorMessage(
        error?.message ||
          "Wystąpił błąd podczas analizowania tekstu. Upewnij się, że usługa LLM jest aktywna i dostępna."
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const taskConfig = settings?.tasks_config?.knowledge_base_parsing;
  const registryModels = settings?.models || [];
  const defaultAssignedModel =
    registryModels.find((m) => m.id === taskConfig?.primary_model_id) ||
    (registryModels.length === 1 ? registryModels[0] : undefined);
  const localModelName =
    taskConfig?.local_model?.model || settings?.ollama_model || "gemma4:12b";
  const cloudModelName =
    taskConfig?.cloud_model?.model || settings?.api_model || "gemini-2.5-flash";

  const charCount = text.length;
  const estimatedTokens = Math.ceil(charCount / 4);
  const isOverCharLimit = charCount > MAX_TEXT_LENGTH;
  const isNearContextLimit =
    contextWindow > 0 && estimatedTokens > contextWindow * 0.75;

  const isFileModified =
    selectedFile !== null && loadedFileText !== null && text !== loadedFileText;
  const fileLineCount = loadedFileText ? loadedFileText.split(/\r\n|\r|\n/).length : 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Inteligentne uzupełnianie Bazy Wiedzy przez AI"
      description="Wklej swoje CV, profil z LinkedIn, notatki lub wgraj plik .txt / .md — model AI automatycznie wyodrębni informacje i zorganizuje strukturę bazy wiedzy."
      maxWidth="4xl"
    >
      {isAnalyzing ? (
        /* Analyzing / Loading View */
        <div className="py-12 px-4 flex flex-col items-center justify-center text-center space-y-6">
          <div className="relative">
            <div className="absolute -inset-4 rounded-full bg-indigo-500/20 animate-ping" />
            <div className="relative h-20 w-20 rounded-full bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center shadow-none">
              <Sparkles className="h-10 w-10 text-white animate-spin" />
            </div>
          </div>

          <div className="space-y-2 max-w-md">
            <h3 className="text-lg font-bold text-slate-900 dark:text-neutral-100">
              Analizowanie i strukturyzacja danych...
            </h3>
            <p className="text-sm font-medium text-indigo-600 dark:text-indigo-400 animate-pulse">
              Model AI analizuje wprowadzony materiał i dopasowuje go do struktury bazy wiedzy...
            </p>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <div className="h-2 w-8 rounded-full bg-indigo-600 dark:bg-indigo-500 animate-pulse" />
            <div className="h-2 w-8 rounded-full bg-indigo-600/70 dark:bg-indigo-500/70 animate-pulse delay-75" />
            <div className="h-2 w-8 rounded-full bg-indigo-600/40 dark:bg-indigo-500/40 animate-pulse delay-150" />
          </div>

          <p className="text-xs text-slate-400 dark:text-neutral-500 max-w-sm">
            Model językowy weryfikuje chronologię, wydobywa technologie, formułuje
            osiągnięcia oraz mapuje sekcje kontaktu i edukacji.
          </p>
        </div>
      ) : (
        /* Form View */
        <div className="space-y-6">
          {errorMessage && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-xs text-rose-700 dark:bg-rose-950/50 dark:border-rose-900/60 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* 1. File Dropzone + Raw Textarea Input */}
          <div className="space-y-3">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
              1. Treść źródłowa (CV, LinkedIn, projekty, notatki lub plik .txt / .md):
            </label>

            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,text/plain,text/markdown"
              onChange={handleFileInputChange}
              className="hidden"
            />

            {/* Drag & Drop Zone */}
            <div
              onDragEnter={handleDragEnter}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`rounded-xl border border-dashed p-4 transition-colors cursor-pointer outline-none focus:outline-none focus:ring-2 focus:ring-indigo-500/40 ${
                isDragging
                  ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30 dark:border-indigo-400"
                  : "border-slate-300 bg-slate-50/70 hover:bg-slate-100/70 dark:border-neutral-700 dark:bg-neutral-950 dark:hover:bg-neutral-800/40"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <Upload className="h-5 w-5" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-slate-800 dark:text-neutral-200">
                      Przeciągnij i upuść plik <span className="font-mono">.txt</span> lub{" "}
                      <span className="font-mono">.md</span> tutaj
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                      Maksymalny rozmiar pliku: 1 MB · Kodowanie UTF-8 · Zawartość możesz przejrzeć przed wysłaniem
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="shrink-0 text-xs"
                >
                  Wybierz plik .txt / .md
                </Button>
              </div>
            </div>

            {/* Attached File Card */}
            {selectedFile && (
              <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-950 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-slate-900 dark:text-neutral-100 truncate">
                        {selectedFile.name}
                      </span>
                      {isFileModified && (
                        <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          Treść zmodyfikowana — zostanie wysłana jako tekst
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                      {formatBytes(selectedFile.size)} · {fileLineCount.toLocaleString("pl-PL")}{" "}
                      linii · {(loadedFileText?.length ?? 0).toLocaleString("pl-PL")} znaków
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleRemoveFile}
                  className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:text-rose-300 dark:hover:bg-rose-950/40 shrink-0 text-xs"
                >
                  <X className="h-3.5 w-3.5" />
                  Usuń plik
                </Button>
              </div>
            )}

            <Textarea
              placeholder="Wklej tutaj całą treść swojego CV, profil z LinkedIn, listę projektów, osiągnięć lub surowe notatki o Twoim doświadczeniu..."
              rows={14}
              className="min-h-[280px] font-mono text-sm leading-relaxed"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />

            {/* Character & Approximate Token Counter + Warnings */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-neutral-400">
                Im więcej szczegółów podasz (daty, technologie, odpowiedzialności), tym dokładniej model wypełni poszczególne sekcje.
              </span>
              <div className="flex items-center gap-3 shrink-0 font-mono">
                <span
                  className={
                    isOverCharLimit
                      ? "text-rose-600 dark:text-rose-400 font-semibold"
                      : "text-slate-500 dark:text-neutral-400"
                  }
                >
                  {charCount.toLocaleString("pl-PL")} / 200 000 znaków
                </span>
                <span className="text-slate-300 dark:text-neutral-700">·</span>
                <span
                  className={
                    isNearContextLimit
                      ? "text-amber-600 dark:text-amber-400 font-semibold"
                      : "text-slate-500 dark:text-neutral-400"
                  }
                >
                  ~{estimatedTokens.toLocaleString("pl-PL")} tok.
                </span>
              </div>
            </div>

            {(isOverCharLimit || isNearContextLimit) && (
              <div
                className={`rounded-xl p-3 text-xs flex items-center gap-2 ${
                  isOverCharLimit
                    ? "bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/50 dark:text-rose-300"
                    : "bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/40 dark:border-transparent dark:text-amber-300"
                }`}
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {isOverCharLimit
                    ? "Przekroczono maksymalny limit 200 000 znaków. Skróć wprowadzony tekst przed rozpoczęciem analizy."
                    : "Szacowana objętość tekstu przekracza 75% wybranego okna kontekstowego. Rozważ zwiększenie limitu tokenów poniżej, aby uniknąć ucięcia kontekstu."}
                </span>
              </div>
            )}
          </div>

          {/* 2. AI Engine Selector */}
          <div className="space-y-3">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
              2. Silnik sztucznej inteligencji:
            </label>
            <Select
              value={llmEngine}
              onChange={(e) => handleEngineChange(e.target.value)}
            >
              <option value="default">
                {defaultAssignedModel
                  ? `Domyślny dla akcji (${defaultAssignedModel.name})`
                  : "Domyślnie (zgodnie z konfiguracją systemu)"}
              </option>
              {registryModels.map((m) => (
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
              <div className="p-4 rounded-xl bg-slate-50/60 dark:bg-neutral-950 border border-slate-200/80 dark:border-transparent space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer text-xs font-medium text-slate-700 dark:text-neutral-300">
                  <input
                    type="checkbox"
                    checked={useDefaultApiKey}
                    onChange={(e) => setUseDefaultApiKey(e.target.checked)}
                    className="rounded-md border-slate-300 dark:border-neutral-700 text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                  />
                  <span>Użyj domyślnego klucza API z konfiguracji serwera</span>
                </label>

                <Input
                  label="Własny klucz API"
                  type="password"
                  placeholder={
                    useDefaultApiKey
                      ? "Aktywny klucz domyślny z pliku .env"
                      : "Wklej swój klucz API (np. AIza... lub sk-...)"
                  }
                  value={customApiKey}
                  onChange={(e) => setCustomApiKey(e.target.value)}
                  disabled={useDefaultApiKey}
                  helperText={
                    useDefaultApiKey
                      ? "Odznacz powyższy checkbox, aby podać inny klucz API."
                      : "System automatycznie rozpozna dostawcę na podstawie formatu klucza."
                  }
                />
              </div>
            )}

            {/* Optional Model Override */}
            {(llmEngine === "local" || llmEngine === "api") && (
              <Input
                label="Niestandardowa nazwa modelu (Opcjonalnie)"
                placeholder={
                  llmEngine === "local" ? localModelName : cloudModelName
                }
                value={customModel}
                onChange={(e) => setCustomModel(e.target.value)}
                helperText={
                  llmEngine === "local"
                    ? `Pozostaw puste, aby zastosować aktywny model z ustawień zadania (${localModelName}).`
                    : `Pozostaw puste, aby zastosować aktywny model z ustawień zadania (${cloudModelName}).`
                }
              />
            )}

            {/* Thinking / Reasoning Mode Switch */}
            <div className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950">
              <span className="text-xs font-semibold text-slate-700 dark:text-neutral-300">
                Tryb pracy modelu:
              </span>

              <div className="inline-flex rounded-xl border border-slate-200 dark:border-transparent p-1 bg-slate-100 dark:bg-neutral-900 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => {
                    hasModifiedThinkingRef.current = true;
                    setEnableThinking(true);
                  }}
                  className={`px-3 py-1.5 rounded-lg transition-colors duration-150 flex items-center gap-1.5 select-none whitespace-nowrap font-semibold cursor-pointer outline-none focus:outline-none ${
                    enableThinking
                      ? "bg-indigo-600 text-white shadow-none"
                      : "text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                  }`}
                >
                  <Brain className="h-3.5 w-3.5 shrink-0" />
                  Tryb namysłu
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hasModifiedThinkingRef.current = true;
                    setEnableThinking(false);
                  }}
                  className={`px-3 py-1.5 rounded-lg transition-colors duration-150 flex items-center gap-1.5 select-none whitespace-nowrap font-semibold cursor-pointer outline-none focus:outline-none ${
                    !enableThinking
                      ? "bg-amber-500 text-white shadow-none"
                      : "text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                  }`}
                >
                  <Zap className="h-3.5 w-3.5 shrink-0" />
                  Natychmiastowa odpowiedź
                </button>
              </div>
            </div>

            {/* Context Window Configuration */}
            <div className="p-4 rounded-xl border border-slate-200/80 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="text-xs font-semibold text-slate-700 dark:text-neutral-300">
                    Rozmiar okna kontekstowego (tokeny):
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-32">
                    <Input
                      type="number"
                      min={MIN_CONTEXT_WINDOW}
                      max={MAX_CONTEXT_WINDOW}
                      step={1024}
                      value={contextWindow || ""}
                      onChange={(e) => {
                        hasModifiedContextRef.current = true;
                        const val = parseInt(e.target.value, 10);
                        setContextWindow(isNaN(val) ? 0 : val);
                      }}
                      className="text-right font-mono text-sm h-8 dark:bg-neutral-900"
                      placeholder="32768"
                    />
                  </div>
                  <span className="text-xs text-slate-500 dark:text-neutral-400">tok.</span>
                </div>
              </div>

              {/* Preset pill buttons */}
              <div className="flex flex-wrap gap-2">
                {CONTEXT_WINDOW_PRESETS.map((preset) => {
                  const isSelected = contextWindow === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => {
                        hasModifiedContextRef.current = true;
                        setContextWindow(preset.value);
                      }}
                      className={`px-3 py-1.5 text-xs rounded-xl font-semibold transition-all duration-150 select-none shadow-none cursor-pointer outline-none focus:outline-none ${
                        isSelected
                          ? "bg-indigo-600 border-2 border-indigo-600 text-white"
                          : "border border-slate-200/80 bg-white hover:bg-slate-100 text-slate-700 dark:border-transparent dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-slate-500 dark:text-neutral-400 leading-relaxed">
                Domyślnie 32 768 tokenów (32k). Wyższa wartość zapobiega ucinaniu długich odpowiedzi i pozwala na swobodne generowanie toku rozumowania (thinking) przez model.
              </p>
            </div>
          </div>

          {/* 3. Integration Mode Selection (Merge vs Replace) */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
              3. Sposób wdrożenia zmian do bazy wiedzy:
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode("merge")}
                className={`p-4 rounded-2xl border text-left transition-all flex flex-col gap-1.5 cursor-pointer shadow-none outline-none focus:outline-none ${
                  mode === "merge"
                    ? "border-2 border-indigo-600 bg-indigo-50/50 dark:border-indigo-500 dark:bg-indigo-950/40"
                    : "border border-slate-200/80 dark:border-transparent hover:border-slate-300 bg-white dark:bg-neutral-950 dark:hover:bg-neutral-800/40"
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-xs text-slate-900 dark:text-neutral-100">
                  <GitMerge className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Scal z istniejącymi danymi (zalecane)</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-neutral-400 leading-relaxed">
                  Zachowuje obecne wpisy i dołącza nowo wykryte pozycje, projekty oraz technologie.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode("replace")}
                className={`p-4 rounded-2xl border text-left transition-all flex flex-col gap-1.5 cursor-pointer shadow-none outline-none focus:outline-none ${
                  mode === "replace"
                    ? "border-2 border-rose-600 bg-rose-50/50 dark:border-rose-500 dark:bg-rose-950/40"
                    : "border border-slate-200/80 dark:border-transparent hover:border-slate-300 bg-white dark:bg-neutral-950 dark:hover:bg-neutral-800/40"
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-xs text-slate-900 dark:text-neutral-100">
                  <Replace className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                  <span>Zastąp całą bazę wiedzy</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-neutral-400 leading-relaxed">
                  Zastępuje profil nowymi danymi. Wszystkie dotychczasowe wpisy zostaną nadpisane.
                </p>
              </button>
            </div>
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-neutral-800">
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={isAnalyzing}
            >
              Anuluj
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={handleSubmit}
              disabled={!text.trim() || isOverCharLimit || isAnalyzing}
              isLoading={isAnalyzing}
              className="gap-2"
            >
              <Sparkles className="h-4 w-4" />
              Rozpocznij uzupełnianie AI
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
