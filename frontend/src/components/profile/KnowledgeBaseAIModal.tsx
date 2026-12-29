import React, { useState, useEffect, useRef } from "react";
import {
  Sparkles,
  AlertCircle,
  GitMerge,
  Replace,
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
import { Textarea } from "../ui/Textarea";
import { Modal } from "../ui/Modal";


const MAX_FILE_SIZE_BYTES = 1_048_576; // 1 MB (.txt / .md)
const MAX_PDF_SIZE_BYTES = 10_485_760; // 10 MB (.pdf)
const MIN_TEXT_LENGTH = 5;
const MAX_TEXT_LENGTH = 200_000;

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes >= 1_048_576) {
    const mb = bytes / 1_048_576;
    return `${mb.toFixed(1).replace(".", ",")} MB`;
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

  const [llmEngine] = useState<string>("default");
  const [useDefaultApiKey] = useState(true);
  const [customApiKey] = useState("");
  const [customModel] = useState("");
  const [contextWindow, setContextWindow] = useState<number>(32768);
  const [mode, setMode] = useState<"merge" | "replace">("merge");

  const [, setSettings] = useState<AppSettingsRead | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const llmEngineRef = useRef(llmEngine);
  llmEngineRef.current = llmEngine;

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;

    api.settings
      .get()
      .then((data) => {
        if (cancelled) return;
        setSettings(data);
        const taskConfig = data.tasks_config?.knowledge_base_parsing;
        const activeConfig = getActiveModelConfig(data, taskConfig, llmEngineRef.current);
        if (activeConfig) {
          setContextWindow(activeConfig.context_window);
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


  const processSelectedFile = async (file: File) => {
    const isPdf = /\.pdf$/i.test(file.name);
    const isText = /\.(txt|md)$/i.test(file.name);

    if (!isText && !isPdf) {
      setErrorMessage(
        "Obsługiwane są wyłącznie pliki tekstowe (.txt), Markdown (.md) oraz dokumenty PDF (.pdf)."
      );
      return;
    }

    if (isPdf) {
      if (file.size > MAX_PDF_SIZE_BYTES) {
        setErrorMessage("Maksymalny dopuszczalny rozmiar pliku PDF to 10 MB.");
        return;
      }
      if (file.size < 10) {
        setErrorMessage("Wybrany plik PDF jest pusty lub uszkodzony.");
        return;
      }
      setErrorMessage(null);
      setSelectedFile(file);
      setLoadedFileText(null);
      setText("");
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setErrorMessage("Maksymalny dopuszczalny rozmiar pliku tekstowego to 1 MB.");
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
      setText("");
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

  const isPdfSelected = Boolean(selectedFile && /\.pdf$/i.test(selectedFile.name));

  const handleSubmit = async () => {
    const trimmedText = (selectedFile ? loadedFileText ?? "" : text).trim();

    if (!isPdfSelected) {
      if (!trimmedText || trimmedText.length < MIN_TEXT_LENGTH) {
        setErrorMessage("Wprowadź tekst o długości minimum 5 znaków.");
        return;
      }

      if (trimmedText.length > MAX_TEXT_LENGTH) {
        setErrorMessage("Tekst przekracza maksymalny limit 200 000 znaków.");
        return;
      }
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
          providerValue = trimmedKey.startsWith("sk-or-")
            ? "openrouter"
            : trimmedKey.startsWith("sk-")
              ? "openai"
              : "gemini";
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
        enable_thinking: null,
        context_window: null,
        mode,
        ai_model_id: selectedAiModelId,
      };

      const updatedProfile = selectedFile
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

  const charCount = selectedFile ? (loadedFileText?.length ?? 0) : text.length;
  const estimatedTokens = Math.ceil(charCount / 4);
  const isOverCharLimit = !isPdfSelected && charCount > MAX_TEXT_LENGTH;
  const isNearContextLimit =
    !isPdfSelected && contextWindow > 0 && estimatedTokens > contextWindow * 0.75;

  const fileLineCount = loadedFileText ? loadedFileText.split(/\r\n|\r|\n/).length : 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Uzupełnij bazę wiedzy za pomocą AI"
      description="Wgraj CV (.pdf, .md, .txt) lub wklej dowolny opis doświadczenia — model AI uporządkuje treść w sekcjach profilu."
      maxWidth="4xl"
    >
      {isAnalyzing ? (
        /* Analyzing / Loading View */
        <div className="py-12 px-4 flex flex-col items-center justify-center text-center space-y-6">
          <div className="relative">
            <div className="absolute -inset-4 rounded-full bg-brand-500/20 animate-ping" />
            <div className="relative h-20 w-20 rounded-full bg-gradient-to-tr from-brand-600 to-brand-400 flex items-center justify-center shadow-none">
              <Sparkles className="h-10 w-10 text-white animate-spin" />
            </div>
          </div>

          <div className="space-y-2 max-w-md">
            <h3 className="text-lg font-bold text-slate-900 dark:text-neutral-100">
              Analizowanie i strukturyzacja danych...
            </h3>
            <p className="text-sm font-medium text-brand-600 dark:text-brand-400 animate-pulse">
              Model AI analizuje wprowadzony materiał i dopasowuje go do struktury bazy wiedzy...
            </p>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <div className="h-2 w-8 rounded-full bg-brand-600 dark:bg-brand-500 animate-pulse" />
            <div className="h-2 w-8 rounded-full bg-brand-600/70 dark:bg-brand-500/70 animate-pulse delay-75" />
            <div className="h-2 w-8 rounded-full bg-brand-600/40 dark:bg-brand-500/40 animate-pulse delay-150" />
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

          {/* File Dropzone + Raw Textarea Input */}
          <div className="space-y-3">

            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf"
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
              className={`rounded-xl border border-dashed p-4 transition-colors cursor-pointer outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40 ${
                isDragging
                  ? "border-brand-500 bg-brand-50/70 dark:bg-brand-950/30 dark:border-brand-400"
                  : "border-slate-300 bg-stone-50 hover:bg-stone-100/80 dark:border-neutral-700 dark:bg-neutral-950 dark:hover:bg-neutral-800/50"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
                    <Upload className="h-5 w-5" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-slate-800 dark:text-neutral-200">
                      Przeciągnij i upuść plik <span className="font-mono">.txt</span>,{" "}
                      <span className="font-mono">.md</span> lub{" "}
                      <span className="font-mono">.pdf</span> tutaj
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                      Tekst (.txt, .md) do 1 MB (UTF-8) · PDF do 10 MB (analiza multimodalna)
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
                  Wybierz plik .txt / .md / .pdf
                </Button>
              </div>
            </div>

            {/* Attached File Card */}
            {selectedFile ? (
              <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-950 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-slate-900 dark:text-neutral-100 truncate">
                      Wgrano plik: {selectedFile.name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                      {isPdfSelected
                        ? `${formatBytes(selectedFile.size)} · Dokument PDF (bezpośrednia analiza multimodalna)`
                        : `${formatBytes(selectedFile.size)} · ${fileLineCount.toLocaleString("pl-PL")} linii · ${(loadedFileText?.length ?? 0).toLocaleString("pl-PL")} znaków`}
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
            ) : (
              <Textarea
                placeholder="Wklej tutaj całą treść swojego CV, profil z LinkedIn, listę projektów, osiągnięć lub surowe notatki o Twoim doświadczeniu..."
                rows={14}
                className="min-h-[280px] font-mono text-sm leading-relaxed"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            )}

            {/* Character & Approximate Token Counter + Warnings */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-neutral-400">
                {isPdfSelected
                  ? "Dokument PDF zostanie przeanalizowany bezpośrednio (z zachowaniem układu, tabel i linków)."
                  : "Im więcej szczegółów podasz (daty, technologie, odpowiedzialności), tym dokładniej model wypełni poszczególne sekcje."}
              </span>
              {!isPdfSelected && (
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
              )}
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

          {/* 2. Integration Mode Selection (Merge vs Replace) */}
          <div className="space-y-2">
            <label className="block text-sm sm:text-base font-semibold text-slate-900 dark:text-neutral-100">
              Sposób wdrożenia zmian do bazy wiedzy
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMode("merge")}
                className={`p-4 rounded-2xl border text-left transition-all flex flex-col gap-1.5 cursor-pointer shadow-none outline-none focus:outline-none ${
                  mode === "merge"
                    ? "border-2 border-brand-600 bg-brand-50/50 dark:border-brand-500 dark:bg-brand-950/40"
                    : "border border-slate-200/80 dark:border-transparent hover:border-slate-300 bg-white dark:bg-neutral-950 dark:hover:bg-neutral-800/40"
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-xs text-slate-900 dark:text-neutral-100">
                  <GitMerge className="h-4 w-4 text-brand-600 dark:text-brand-400" />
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
              disabled={(!selectedFile && !text.trim()) || isOverCharLimit || isAnalyzing}
              isLoading={isAnalyzing}
              className="gap-2 disabled:opacity-100 disabled:bg-stone-200 disabled:text-slate-500 dark:disabled:bg-neutral-800 dark:disabled:text-neutral-500"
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
