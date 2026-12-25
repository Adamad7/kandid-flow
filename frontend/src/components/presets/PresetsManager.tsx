import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  Building2,
  Check,
  CopyPlus,
  Download,
  Edit2,
  Eye,
  FileText,
  Layers,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "../../lib/api";
import type {
  BaseCVPresetRead,
  CVPreviewResponse,
  CVVersionWithJobRead,
  JobOfferSummaryRead,
} from "../../types";
import { Button } from "../ui/Button";
import {
  toAnchorRect,
  useConfirm,
  useToast,
  type AnchorRect,
} from "../ui/FeedbackProvider";
import { Modal } from "../ui/Modal";
import { Badge } from "../ui/Badge";
import { Input } from "../ui/Input";

export interface PresetsManagerProps {
  onCreatePreset: () => void;
  onEditPreset: (preset: BaseCVPresetRead) => void;
  onOpenCVVersion: (cv: CVVersionWithJobRead) => void;
  refreshTrigger?: number;
}

type LanguageFilter = "all" | "pl" | "en";

const A4_WIDTH_PX = 793.7;
const A4_HEIGHT_PX = 1122.52;
const PREVIEW_BASE_SCALE = 1.2;
const PREVIEW_MODAL_CHROME_PX = 120;
const PREVIEW_MODAL_MIN_WIDTH_PX = 896;

function sanitizeFilenamePart(value: string): string {
  const normalized = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized || "cv";
}

function getCVDisplayName(cv: CVVersionWithJobRead): string {
  return cv.title?.trim() || `CV v${cv.version_number}`;
}

export const PresetsManager: React.FC<PresetsManagerProps> = ({
  onCreatePreset,
  onEditPreset,
  onOpenCVVersion,
  refreshTrigger = 0,
}) => {
  const confirm = useConfirm();
  const toast = useToast();

  // Data state
  const [presets, setPresets] = useState<BaseCVPresetRead[]>([]);
  const [cvVersions, setCvVersions] = useState<CVVersionWithJobRead[]>([]);
  const [isLoadingPresets, setIsLoadingPresets] = useState(true);
  const [isLoadingCVs, setIsLoadingCVs] = useState(true);

  // Search & filter for CV tiles
  const [searchQuery, setSearchQuery] = useState("");
  const [languageFilter, setLanguageFilter] = useState<LanguageFilter>("all");

  // Per-item busy states
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [openingCVId, setOpeningCVId] = useState<string | null>(null);

  // Inline rename state (shared for presets and CVs)
  const [renamingTarget, setRenamingTarget] = useState<{
    kind: "preset" | "cv";
    id: string;
  } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [isSavingRename, setIsSavingRename] = useState(false);

  // Quick Preview Modal State (Presets & CVs)
  const [previewTarget, setPreviewTarget] = useState<
    | { kind: "preset"; preset: BaseCVPresetRead }
    | { kind: "cv"; cv: CVVersionWithJobRead }
    | null
  >(null);
  const [previewResult, setPreviewResult] = useState<CVPreviewResponse | null>(
    null
  );
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState(1);

  // Duplicate CV (New Version) Modal State
  const [duplicateSourceCV, setDuplicateSourceCV] =
    useState<CVVersionWithJobRead | null>(null);
  const [duplicateTitle, setDuplicateTitle] = useState("");
  const [duplicateTargetJobId, setDuplicateTargetJobId] = useState("");
  const [availableJobs, setAvailableJobs] = useState<JobOfferSummaryRead[]>([]);
  const [isLoadingJobs, setIsLoadingJobs] = useState(false);
  const [isDuplicatingCV, setIsDuplicatingCV] = useState(false);

  // Promote CV to Base Template Modal State
  const [promoteSourceCV, setPromoteSourceCV] =
    useState<CVVersionWithJobRead | null>(null);
  const [promoteTitle, setPromoteTitle] = useState("");
  const [isPromotingPreset, setIsPromotingPreset] = useState(false);

  const fetchPresets = useCallback(async () => {
    try {
      setIsLoadingPresets(true);
      const data = await api.presets.list();
      setPresets(data);
    } catch {
      toast.error("Nie udało się pobrać szablonów bazowych.");
    } finally {
      setIsLoadingPresets(false);
    }
  }, [toast]);

  const fetchAllCVs = useCallback(async () => {
    try {
      setIsLoadingCVs(true);
      const data = await api.cv.listAll();
      setCvVersions(data);
    } catch {
      toast.error("Nie udało się pobrać listy CV.");
    } finally {
      setIsLoadingCVs(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchPresets();
    void fetchAllCVs();
  }, [fetchPresets, fetchAllCVs, refreshTrigger]);

  const filteredCVs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cvVersions.filter((cv) => {
      if (languageFilter !== "all" && cv.language.toLowerCase() !== languageFilter) {
        return false;
      }
      if (!q) return true;
      const name = getCVDisplayName(cv).toLowerCase();
      const role = (cv.job_role_title || cv.layout_schema?.job_title || "").toLowerCase();
      const company = (cv.job_company_name || "").toLowerCase();
      return name.includes(q) || role.includes(q) || company.includes(q);
    });
  }, [cvVersions, languageFilter, searchQuery]);

  // ---------------------------------------------------------------------------
  // Shared Helpers
  // ---------------------------------------------------------------------------

  const triggerPdfDownload = (blob: Blob, filename: string) => {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const startInlineRename = (
    kind: "preset" | "cv",
    id: string,
    currentName: string
  ) => {
    setRenamingTarget({ kind, id });
    setRenameDraft(currentName);
  };

  const cancelInlineRename = () => {
    setRenamingTarget(null);
    setRenameDraft("");
  };

  const commitInlineRename = async () => {
    if (!renamingTarget || isSavingRename) return;
    const trimmed = renameDraft.trim();

    if (renamingTarget.kind === "preset" && !trimmed) {
      toast.warning("Nazwa szablonu bazowego nie może być pusta.");
      return;
    }

    try {
      setIsSavingRename(true);
      if (renamingTarget.kind === "preset") {
        const updated = await api.presets.update(renamingTarget.id, {
          title: trimmed,
        });
        setPresets((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        toast.success("Zmieniono nazwę szablonu bazowego.");
      } else {
        const updated = await api.cv.updateVersion(renamingTarget.id, {
          title: trimmed || null,
        });
        setCvVersions((prev) =>
          prev.map((item) =>
            item.id === updated.id ? { ...item, title: updated.title } : item
          )
        );
        toast.success("Zmieniono nazwę CV.");
      }
      cancelInlineRename();
    } catch {
      toast.error("Nie udało się zapisać nowej nazwy.");
    } finally {
      setIsSavingRename(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Preset Actions
  // ---------------------------------------------------------------------------

  const handleDeletePreset = (
    preset: BaseCVPresetRead,
    anchorRect?: AnchorRect | null
  ) => {
    void confirm({
      title: "Usunąć szablon bazowy?",
      description: `Szablon „${preset.title}” zostanie trwale usunięty.`,
      confirmLabel: "Usuń szablon",
      cancelLabel: "Anuluj",
      variant: "destructive",
      anchorRect,
      onConfirm: async () => {
        try {
          await api.presets.delete(preset.id);
          await fetchPresets();
          toast.success("Usunięto szablon bazowy.");
        } catch {
          toast.error("Nie udało się usunąć szablonu.");
        }
      },
    });
  };

  const handleDuplicatePreset = async (preset: BaseCVPresetRead) => {
    try {
      const copyTitle = `${preset.title} (kopia)`.slice(0, 100);
      const created = await api.presets.create({
        title: copyTitle,
        language: preset.language,
        layout_schema: preset.layout_schema,
      });
      setPresets((prev) => [created, ...prev]);
      toast.success(`Utworzono nowy szablon „${created.title}”.`);
    } catch {
      toast.error("Nie udało się zduplikować szablonu bazowego.");
    }
  };

  const handleDownloadPresetPdf = async (preset: BaseCVPresetRead) => {
    try {
      setExportingId(`preset:${preset.id}`);
      const blob = await api.cv.exportPdf({
        sections: [],
        job_offer_id: null,
        language: preset.language || "pl",
        layout_schema: preset.layout_schema,
      });
      triggerPdfDownload(blob, `Szablon_${sanitizeFilenamePart(preset.title)}.pdf`);
    } catch {
      toast.error("Nie udało się wygenerować pliku PDF dla szablonu.");
    } finally {
      setExportingId(null);
    }
  };

  const handleOpenPreview = async (preset: BaseCVPresetRead) => {
    setZoomScale(1);
    setPreviewTarget({ kind: "preset", preset });
    setPreviewResult(null);
    setPreviewError(null);
    setIsPreviewLoading(true);

    try {
      const res = await api.presets.preview(preset.id);
      setPreviewResult(res);
    } catch {
      setPreviewError("Błąd kompilacji szablonu w silniku Typst.");
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleOpenCVPreview = async (cv: CVVersionWithJobRead) => {
    setZoomScale(1);
    setPreviewTarget({ kind: "cv", cv });
    setPreviewResult(null);
    setPreviewError(null);
    setIsPreviewLoading(true);

    try {
      const res = await api.cv.preview({
        sections: [],
        job_offer_id: cv.job_offer_id,
        language: cv.language || "pl",
        layout_schema: cv.layout_schema,
      });
      setPreviewResult(res);
    } catch {
      setPreviewError("Błąd kompilacji podglądu CV w silniku Typst.");
    } finally {
      setIsPreviewLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // CV Tile Actions
  // ---------------------------------------------------------------------------

  const handleOpenCV = (cv: CVVersionWithJobRead) => {
    setOpeningCVId(cv.id);
    onOpenCVVersion(cv);
    window.setTimeout(() => setOpeningCVId(null), 600);
  };

  const handleDownloadCVPdf = async (cv: CVVersionWithJobRead) => {
    try {
      setExportingId(`cv:${cv.id}`);
      const blob = await api.cv.exportPdf({
        sections: [],
        job_offer_id: cv.job_offer_id,
        language: cv.language || "pl",
        layout_schema: cv.layout_schema,
      });
      const basePart = sanitizeFilenamePart(
        cv.title || cv.job_role_title || `cv_v${cv.version_number}`
      );
      const companyPart = cv.job_company_name
        ? `_${sanitizeFilenamePart(cv.job_company_name)}`
        : "";
      triggerPdfDownload(blob, `CV_${basePart}${companyPart}.pdf`);
    } catch {
      toast.error("Nie udało się wygenerować pliku PDF.");
    } finally {
      setExportingId(null);
    }
  };

  const handleDeleteCV = (
    cv: CVVersionWithJobRead,
    anchorRect?: AnchorRect | null
  ) => {
    const label = getCVDisplayName(cv);
    void confirm({
      title: "Usunąć wersję CV?",
      description: `CV „${label}”${
        cv.job_company_name ? ` (${cv.job_company_name})` : ""
      } zostanie trwale usunięte.`,
      confirmLabel: "Usuń CV",
      cancelLabel: "Anuluj",
      variant: "destructive",
      anchorRect,
      onConfirm: async () => {
        try {
          await api.cv.deleteVersion(cv.id);
          setCvVersions((prev) => prev.filter((item) => item.id !== cv.id));
          toast.success("Usunięto wersję CV.");
        } catch {
          toast.error("Nie udało się usunąć wersji CV.");
        }
      },
    });
  };

  const openDuplicateCVModal = (cv: CVVersionWithJobRead) => {
    setDuplicateSourceCV(cv);
    setDuplicateTitle(`${getCVDisplayName(cv)} (kopia)`.slice(0, 200));
    setDuplicateTargetJobId(cv.job_offer_id);

    setIsLoadingJobs(true);
    api.jobs
      .list({ limit: 200 })
      .then((jobs) => setAvailableJobs(jobs))
      .catch(() => setAvailableJobs([]))
      .finally(() => setIsLoadingJobs(false));
  };

  const handleConfirmDuplicateCV = async (openInEditorAfter: boolean) => {
    if (!duplicateSourceCV || isDuplicatingCV) return;
    try {
      setIsDuplicatingCV(true);
      const created = await api.cv.duplicateVersion(duplicateSourceCV.id, {
        title: duplicateTitle.trim() || null,
        target_job_offer_id:
          duplicateTargetJobId &&
          duplicateTargetJobId !== duplicateSourceCV.job_offer_id
            ? duplicateTargetJobId
            : null,
      });
      setCvVersions((prev) => [created, ...prev]);
      setDuplicateSourceCV(null);
      toast.success(`Utworzono nową wersję „${getCVDisplayName(created)}”.`);
      if (openInEditorAfter) {
        onOpenCVVersion(created);
      }
    } catch {
      toast.error("Nie udało się utworzyć nowej wersji CV.");
    } finally {
      setIsDuplicatingCV(false);
    }
  };

  const openPromotePresetModal = (cv: CVVersionWithJobRead) => {
    setPromoteSourceCV(cv);
    const suggested = (
      cv.job_role_title ||
      cv.layout_schema?.job_title ||
      cv.title ||
      "Nowy szablon"
    ).slice(0, 100);
    setPromoteTitle(suggested);
  };

  const handleConfirmPromotePreset = async (openInEditorAfter: boolean) => {
    if (!promoteSourceCV || isPromotingPreset) return;
    const trimmed = promoteTitle.trim();
    if (!trimmed) {
      toast.warning("Podaj nazwę dla nowego szablonu bazowego.");
      return;
    }

    try {
      setIsPromotingPreset(true);
      const created = await api.presets.create({
        title: trimmed.slice(0, 100),
        language: promoteSourceCV.language || "pl",
        layout_schema: promoteSourceCV.layout_schema,
      });
      setPresets((prev) => [created, ...prev]);
      setPromoteSourceCV(null);
      toast.success(`Utworzono szablon bazowy „${created.title}”.`);
      if (openInEditorAfter) {
        onEditPreset(created);
      }
    } catch {
      toast.error("Nie udało się utworzyć szablonu bazowego.");
    } finally {
      setIsPromotingPreset(false);
    }
  };

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-12">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-brand-50/70 p-6 rounded-2xl border border-brand-200/80 shadow-none dark:bg-brand-950/35 dark:border-brand-500/25">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-neutral-100">
            Moje CV i szablony bazowe
          </h2>
          <p className="text-xs text-slate-600 dark:text-neutral-300 mt-1">
            Zarządzaj szablonami bazowymi oraz wszystkimi wygenerowanymi wersjami CV — pobieraj PDF, zmieniaj nazwy, twórz nowe wersje i szablony
          </p>
        </div>

        <Button
          variant="primary"
          onClick={onCreatePreset}
          className="font-semibold shadow-none rounded-xl whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4 mr-1.5" />
          Nowy szablon bazowy
        </Button>
      </div>

      {/* =================================================================== */}
      {/* TOP SECTION: Szablony bazowe                                        */}
      {/* =================================================================== */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Layers className="h-4 w-4 text-brand-600 dark:text-brand-400" />
            <h3 className="text-base font-bold text-slate-900 dark:text-neutral-100">
              Szablony bazowe
            </h3>
            <span className="rounded-full bg-stone-100 dark:bg-neutral-800 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:text-neutral-300">
              {presets.length}
            </span>
          </div>
        </div>

        {isLoadingPresets ? (
          <div className="py-10 text-center text-sm text-slate-400 dark:text-neutral-500 animate-pulse">
            Ładowanie szablonów bazowych...
          </div>
        ) : presets.length === 0 ? (
          <div className="p-10 text-center bg-white rounded-2xl border-2 border-dashed border-slate-200 dark:border-transparent dark:bg-neutral-900 shadow-none">
            <Layers className="h-9 w-9 text-slate-300 dark:text-neutral-600 mx-auto mb-3" />
            <h4 className="text-sm font-semibold text-slate-800 dark:text-neutral-200">
              Brak szablonów bazowych
            </h4>
            <p className="text-xs text-slate-500 dark:text-neutral-400 max-w-sm mx-auto mt-1 mb-4">
              Stwórz szablon stanowiskowy lub utwórz go z dowolnego istniejącego CV poniżej.
            </p>
            <Button
              variant="primary"
              onClick={onCreatePreset}
              className="font-semibold shadow-none rounded-xl"
            >
              <Plus className="h-4 w-4 mr-1" />
              Utwórz pierwszy szablon
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {presets.map((p) => {
              const layout = p.layout_schema;
              const rawSections = Array.isArray(layout)
                ? layout
                : layout?.sections || [];
              const contentSections = rawSections.filter(
                (s) => s.type !== "pagebreak"
              );
              const sectionCount = contentSections.length;
              const isRenaming =
                renamingTarget?.kind === "preset" && renamingTarget.id === p.id;
              const isExporting = exportingId === `preset:${p.id}`;

              return (
                <article
                  key={p.id}
                  onClick={() => {
                    if (!isRenaming) {
                      void handleOpenPreview(p);
                    }
                  }}
                  className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-none hover:border-brand-400/70 dark:hover:bg-neutral-800/70 transition-colors flex flex-col justify-between dark:border-transparent dark:bg-neutral-900 kf-panel-glow cursor-pointer"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-1.5">
                      {isRenaming ? (
                        <div
                          className="flex items-center gap-1.5 flex-1 min-w-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            maxLength={100}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void commitInlineRename();
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                cancelInlineRename();
                              }
                            }}
                            aria-label="Nowa nazwa szablonu bazowego"
                            className="h-8 flex-1 min-w-0 rounded-lg border border-brand-500 dark:border-brand-500/50 bg-stone-50 dark:bg-neutral-950 px-2.5 text-sm font-semibold text-slate-900 dark:text-white outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40"
                          />
                          <button
                            type="button"
                            disabled={isSavingRename}
                            onClick={(e) => {
                              e.stopPropagation();
                              void commitInlineRename();
                            }}
                            className="p-1.5 rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50 cursor-pointer"
                            title="Zapisz nazwę"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              cancelInlineRename();
                            }}
                            className="p-1.5 rounded-lg bg-stone-100 text-slate-600 hover:bg-stone-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700 cursor-pointer"
                            title="Anuluj"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              startInlineRename("preset", p.id, p.title);
                            }}
                            className="text-left font-bold text-slate-900 dark:text-neutral-100 hover:text-brand-600 dark:hover:text-brand-400 hover:underline decoration-dashed underline-offset-4 transition-colors text-base line-clamp-1 min-w-0 cursor-text"
                            title={`${p.title} — kliknij, aby zmienić nazwę`}
                          >
                            {p.title}
                          </button>
                          <Badge
                            variant={p.language === "pl" ? "default" : "secondary"}
                            className="shrink-0"
                          >
                            {p.language.toUpperCase()}
                          </Badge>
                        </>
                      )}
                    </div>

                    <p className="text-xs text-slate-500 dark:text-neutral-400 mb-3">
                      Zmodyfikowano:{" "}
                      {new Date(p.updated_at).toLocaleDateString("pl-PL")}
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {contentSections.slice(0, 4).map((s, idx) => (
                        <span
                          key={s.id || idx}
                          className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 border border-slate-200/80 dark:bg-neutral-800 dark:text-neutral-300 dark:border-transparent"
                        >
                          {s.title || s.type}
                        </span>
                      ))}
                      {sectionCount > 4 && (
                        <span className="text-[11px] font-semibold text-slate-400 dark:text-neutral-500 self-center">
                          +{sectionCount - 4}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Preset Actions */}
                  <div
                    className="pt-3.5 mt-4 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditPreset(p);
                      }}
                      className="text-xs rounded-xl font-semibold shadow-none px-3"
                    >
                      <Edit2 className="h-3.5 w-3.5 mr-1.5" />
                      Edytuj
                    </Button>

                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleOpenPreview(p);
                        }}
                        className="p-1.5 text-slate-500 hover:text-brand-600 hover:bg-stone-100 dark:text-neutral-400 dark:hover:text-brand-400 dark:hover:bg-neutral-800/70 rounded-lg transition-colors cursor-pointer"
                        title="Szybki podgląd Typst"
                        aria-label="Szybki podgląd Typst"
                      >
                        <Eye className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDownloadPresetPdf(p);
                        }}
                        className="p-1.5 text-slate-500 hover:text-brand-600 hover:bg-stone-100 dark:text-neutral-400 dark:hover:text-brand-400 dark:hover:bg-neutral-800/70 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                        title="Pobierz jako PDF"
                        aria-label="Pobierz szablon jako PDF"
                      >
                        {isExporting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDuplicatePreset(p);
                        }}
                        className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-stone-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800/70 rounded-lg transition-colors cursor-pointer"
                        title="Utwórz kopię szablonu"
                        aria-label="Utwórz kopię szablonu"
                      >
                        <CopyPlus className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeletePreset(p, toAnchorRect(e.currentTarget));
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:text-neutral-500 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                        title="Usuń szablon"
                        aria-label="Usuń szablon"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* =================================================================== */}
      {/* BOTTOM SECTION: Wszystkie CV (kompaktowe, czytelne kafelki)         */}
      {/* =================================================================== */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileText className="h-4 w-4 text-brand-600 dark:text-brand-400" />
            <h3 className="text-base font-bold text-slate-900 dark:text-neutral-100">
              Wszystkie CV
            </h3>
            <span className="rounded-full bg-stone-100 dark:bg-neutral-800 px-2.5 py-0.5 text-xs font-semibold text-slate-600 dark:text-neutral-300">
              {filteredCVs.length === cvVersions.length
                ? cvVersions.length
                : `${filteredCVs.length} / ${cvVersions.length}`}
            </span>
          </div>

          {/* Search & Language Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:flex-initial sm:w-72">
              <Search className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Szukaj po nazwie, stanowisku, firmie..."
                aria-label="Szukaj CV"
                className="h-9 w-full rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 pl-8 pr-3 text-xs text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 shadow-none outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors"
              />
            </div>

            <div className="inline-flex items-center rounded-xl bg-stone-100 dark:bg-neutral-900 p-1 gap-0.5">
              {(
                [
                  { id: "all", label: "Wszystkie" },
                  { id: "pl", label: "PL" },
                  { id: "en", label: "EN" },
                ] as const
              ).map((opt) => {
                const active = languageFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLanguageFilter(opt.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? "bg-brand-600 text-white dark:bg-brand-600 dark:text-white"
                        : "bg-transparent text-slate-600 hover:text-slate-900 hover:bg-white/70 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {isLoadingCVs ? (
          <div className="py-12 text-center text-sm text-slate-400 dark:text-neutral-500 animate-pulse">
            Ładowanie listy wszystkich CV...
          </div>
        ) : cvVersions.length === 0 ? (
          <div className="p-12 text-center bg-white rounded-2xl border-2 border-dashed border-slate-200 dark:border-transparent dark:bg-neutral-900 shadow-none">
            <FileText className="h-10 w-10 text-slate-300 dark:text-neutral-600 mx-auto mb-3" />
            <h4 className="text-sm font-semibold text-slate-800 dark:text-neutral-200">
              Brak wygenerowanych CV
            </h4>
            <p className="text-xs text-slate-500 dark:text-neutral-400 max-w-md mx-auto mt-1">
              Wygeneruj pierwsze CV w szczegółach wybranej oferty pracy — pojawi się ono tutaj jako kafelek z szybkim dostępem do PDF, edycji i wersjonowania.
            </p>
          </div>
        ) : filteredCVs.length === 0 ? (
          <div className="p-10 text-center bg-white rounded-2xl border border-slate-200/80 dark:border-transparent dark:bg-neutral-900 shadow-none">
            <p className="text-sm font-medium text-slate-600 dark:text-neutral-300">
              Brak CV pasujących do filtra „{searchQuery}”.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setLanguageFilter("all");
              }}
              className="mt-2 text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
            >
              Wyczyść filtry
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
            {filteredCVs.map((cv) => {
              const displayName = getCVDisplayName(cv);
              const roleTitle =
                cv.job_role_title ||
                cv.layout_schema?.job_title ||
                "Stanowisko nieokreślone";
              const companyName = cv.job_company_name || "Brak nazwy firmy";
              const isRenaming =
                renamingTarget?.kind === "cv" && renamingTarget.id === cv.id;
              const isExporting = exportingId === `cv:${cv.id}`;
              const isOpening = openingCVId === cv.id;

              return (
                <article
                  key={cv.id}
                  onClick={() => {
                    if (!isRenaming) {
                      void handleOpenCVPreview(cv);
                    }
                  }}
                  className="group bg-white rounded-2xl border border-slate-200/80 p-4 shadow-none hover:border-brand-400/70 dark:border-transparent dark:bg-neutral-900 dark:hover:bg-neutral-800/70 transition-colors flex flex-col justify-between kf-panel-glow cursor-pointer"
                >
                  {/* Top Content Area */}
                  <div className="space-y-2.5">
                    {/* Row 1: CV Name (click to rename) + Version/Language Badges */}
                    <div className="flex items-start justify-between gap-2">
                      {isRenaming ? (
                        <div
                          className="flex items-center gap-1 flex-1 min-w-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            maxLength={200}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void commitInlineRename();
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                cancelInlineRename();
                              }
                            }}
                            placeholder={`CV v${cv.version_number}`}
                            aria-label="Nowa nazwa CV"
                            className="h-7 flex-1 min-w-0 rounded-lg border border-brand-500 dark:border-brand-500/50 bg-stone-50 dark:bg-neutral-950 px-2 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40"
                          />
                          <button
                            type="button"
                            disabled={isSavingRename}
                            onClick={(e) => {
                              e.stopPropagation();
                              void commitInlineRename();
                            }}
                            className="p-1 rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50 cursor-pointer shrink-0"
                            title="Zapisz nazwę"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              cancelInlineRename();
                            }}
                            className="p-1 rounded-lg bg-stone-100 text-slate-600 hover:bg-stone-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700 cursor-pointer shrink-0"
                            title="Anuluj"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              startInlineRename(
                                "cv",
                                cv.id,
                                cv.title || displayName
                              );
                            }}
                            className="text-left font-bold text-sm text-slate-900 dark:text-neutral-100 hover:text-brand-600 dark:hover:text-brand-400 hover:underline decoration-dashed underline-offset-4 transition-colors line-clamp-1 min-w-0 cursor-text"
                            title={`${displayName} — kliknij, aby zmienić nazwę`}
                          >
                            {displayName}
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <span className="rounded-md bg-stone-100 dark:bg-neutral-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:text-neutral-300">
                              v{cv.version_number}
                            </span>
                            <span className="rounded-md bg-brand-50 dark:bg-brand-950/60 px-1.5 py-0.5 text-[10px] font-bold text-brand-700 dark:text-brand-300">
                              {cv.language.toUpperCase()}
                            </span>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Row 2: Role Title & Company Name */}
                    <div className="w-full text-left space-y-1.5">
                      <div
                        className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-neutral-200"
                        title={roleTitle}
                      >
                        <Briefcase className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
                        <span className="truncate">{roleTitle}</span>
                      </div>

                      <div
                        className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-neutral-400"
                        title={companyName}
                      >
                        <Building2 className="h-3.5 w-3.5 text-slate-400 dark:text-neutral-500 shrink-0" />
                        <span className="truncate">{companyName}</span>
                      </div>
                    </div>

                    {/* Row 3: Creation Date */}
                    <p className="text-[11px] text-slate-400 dark:text-neutral-500">
                      {new Date(cv.created_at).toLocaleDateString("pl-PL", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                      })}
                    </p>
                  </div>

                  {/* Direct Action Bar */}
                  <div
                    className="pt-3 mt-3 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={isOpening}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenCV(cv);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-stone-100 text-slate-700 hover:bg-brand-600 hover:text-white dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-brand-600 dark:hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                      title="Otwórz w edytorze CV"
                    >
                      {isOpening ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Edit2 className="h-3.5 w-3.5" />
                      )}
                      <span>Edytuj</span>
                    </button>

                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDownloadCVPdf(cv);
                        }}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-stone-100 dark:text-neutral-400 dark:hover:text-brand-400 dark:hover:bg-neutral-800/70 transition-colors cursor-pointer disabled:opacity-50"
                        title="Pobierz jako PDF"
                        aria-label="Pobierz CV jako PDF"
                      >
                        {isExporting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDuplicateCVModal(cv);
                        }}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-stone-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800/70 transition-colors cursor-pointer"
                        title="Utwórz nową wersję na podstawie tego CV"
                        aria-label="Utwórz nową wersję na podstawie tego CV"
                      >
                        <CopyPlus className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openPromotePresetModal(cv);
                        }}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-brand-600 hover:bg-stone-100 dark:text-neutral-400 dark:hover:text-brand-400 dark:hover:bg-neutral-800/70 transition-colors cursor-pointer"
                        title="Utwórz szablon bazowy z tego CV"
                        aria-label="Utwórz szablon bazowy z tego CV"
                      >
                        <Layers className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCV(cv, toAnchorRect(e.currentTarget));
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:text-neutral-500 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                        title="Usuń CV"
                        aria-label="Usuń CV"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* =================================================================== */}
      {/* MODAL: Nowa wersja na podstawie istniejącego CV                     */}
      {/* =================================================================== */}
      <Modal
        isOpen={!!duplicateSourceCV}
        onClose={() => !isDuplicatingCV && setDuplicateSourceCV(null)}
        title="Nowa wersja na podstawie CV"
        maxWidth="md"
      >
        {duplicateSourceCV && (
          <div className="space-y-4">
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              Tworzenie kopii na podstawie{" "}
              <span className="font-semibold text-slate-800 dark:text-neutral-200">
                {getCVDisplayName(duplicateSourceCV)}
              </span>
              . Możesz nadać jej własną nazwę i przypisać do tej samej lub innej oferty pracy.
            </p>

            <Input
              label="Nazwa nowej wersji CV"
              value={duplicateTitle}
              onChange={(e) => setDuplicateTitle(e.target.value)}
              maxLength={200}
              placeholder="np. CV Backend — wersja skrócona"
              autoFocus
            />

            <div className="space-y-1.5">
              <label
                htmlFor="duplicate-target-job"
                className="block text-xs font-semibold text-slate-700 dark:text-neutral-300"
              >
                Docelowa oferta pracy
              </label>
              <select
                id="duplicate-target-job"
                value={duplicateTargetJobId}
                onChange={(e) => setDuplicateTargetJobId(e.target.value)}
                disabled={isLoadingJobs}
                className="h-10 w-full rounded-xl border border-slate-200/80 dark:border-transparent bg-stone-50 dark:bg-neutral-950 px-3 text-sm text-slate-900 dark:text-neutral-100 shadow-none outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
              >
                <option
                  value={duplicateSourceCV.job_offer_id}
                  className="bg-white text-slate-900 dark:bg-neutral-900 dark:text-white"
                >
                  Ta sama oferta:{" "}
                  {duplicateSourceCV.job_role_title || "Bez tytułu"} —{" "}
                  {duplicateSourceCV.job_company_name || "Brak firmy"}
                </option>
                {availableJobs
                  .filter((j) => j.id !== duplicateSourceCV.job_offer_id)
                  .map((j) => (
                    <option
                      key={j.id}
                      value={j.id}
                      className="bg-white text-slate-900 dark:bg-neutral-900 dark:text-white"
                    >
                      {j.role_title || "Bez tytułu"} —{" "}
                      {j.company_name || "Brak firmy"}
                    </option>
                  ))}
              </select>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={isDuplicatingCV}
                onClick={() => setDuplicateSourceCV(null)}
                className="rounded-xl"
              >
                Anuluj
              </Button>
              <Button
                variant="outline"
                size="sm"
                isLoading={isDuplicatingCV}
                onClick={() => void handleConfirmDuplicateCV(false)}
                className="rounded-xl"
              >
                Utwórz kopię
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isDuplicatingCV}
                onClick={() => void handleConfirmDuplicateCV(true)}
                className="rounded-xl"
              >
                Utwórz i edytuj
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* =================================================================== */}
      {/* MODAL: Utwórz szablon bazowy na podstawie CV                        */}
      {/* =================================================================== */}
      <Modal
        isOpen={!!promoteSourceCV}
        onClose={() => !isPromotingPreset && setPromoteSourceCV(null)}
        title="Utwórz szablon bazowy z CV"
        maxWidth="md"
      >
        {promoteSourceCV && (
          <div className="space-y-4">
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              Układ, sekcje i stylistyka z CV{" "}
              <span className="font-semibold text-slate-800 dark:text-neutral-200">
                {getCVDisplayName(promoteSourceCV)}
              </span>{" "}
              zostaną zapisane jako nowy szablon bazowy ({promoteSourceCV.language.toUpperCase()}).
            </p>

            <Input
              label="Nazwa nowego szablonu bazowego"
              value={promoteTitle}
              onChange={(e) => setPromoteTitle(e.target.value)}
              maxLength={100}
              placeholder="np. Senior Python Developer"
              autoFocus
            />

            <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={isPromotingPreset}
                onClick={() => setPromoteSourceCV(null)}
                className="rounded-xl"
              >
                Anuluj
              </Button>
              <Button
                variant="outline"
                size="sm"
                isLoading={isPromotingPreset}
                onClick={() => void handleConfirmPromotePreset(false)}
                className="rounded-xl"
              >
                Zapisz szablon
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isPromotingPreset}
                onClick={() => void handleConfirmPromotePreset(true)}
                className="rounded-xl"
              >
                Zapisz i edytuj
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* =================================================================== */}
      {/* MODAL: Live Read-Only SVG Preview (Base Template or CV)             */}
      {/* =================================================================== */}
      {previewTarget && (() => {
        const effectiveScale = zoomScale * PREVIEW_BASE_SCALE;
        const scaledWidth = Math.round(A4_WIDTH_PX * effectiveScale);
        const scaledHeight = Math.round(A4_HEIGHT_PX * effectiveScale);
        const modalMaxWidth = Math.max(
          PREVIEW_MODAL_MIN_WIDTH_PX,
          scaledWidth + PREVIEW_MODAL_CHROME_PX
        );

        return (
          <Modal
            isOpen={!!previewTarget}
            onClose={() => setPreviewTarget(null)}
            title={
              previewTarget.kind === "preset"
                ? `Podgląd Typst: ${previewTarget.preset.title}`
                : `${getCVDisplayName(previewTarget.cv)}${
                    previewTarget.cv.job_company_name
                      ? ` — ${previewTarget.cv.job_company_name}`
                      : ""
                  }`
            }
            maxWidth="4xl"
            style={{ maxWidth: `min(100%, ${modalMaxWidth}px)` }}
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:items-center bg-stone-100 dark:bg-neutral-800 px-4 py-2.5 rounded-xl">
                <div className="justify-self-start">
                  {previewTarget.kind === "cv" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={exportingId === `cv:${previewTarget.cv.id}`}
                      onClick={() => void handleDownloadCVPdf(previewTarget.cv)}
                      className="text-xs h-9 rounded-xl"
                    >
                      <Download className="h-3.5 w-3.5 mr-1.5" />
                      Pobierz PDF
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        const toEdit = previewTarget.preset;
                        setPreviewTarget(null);
                        onEditPreset(toEdit);
                      }}
                      className="text-xs h-9 rounded-xl"
                    >
                      <Edit2 className="h-3.5 w-3.5 mr-1.5" />
                      Otwórz w edytorze
                    </Button>
                  )}
                </div>

                <div className="justify-self-center inline-flex items-center gap-1 h-9 px-1 bg-white dark:bg-neutral-900 rounded-xl border border-slate-200/80 dark:border-transparent">
                  <button
                    type="button"
                    disabled={zoomScale <= 0.5}
                    onClick={() =>
                      setZoomScale((s) =>
                        Math.max(0.5, Math.round((s - 0.1) * 100) / 100)
                      )
                    }
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-stone-100 dark:text-neutral-300 dark:hover:text-white dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    title="Oddal"
                    aria-label="Oddal"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                  <span className="text-sm font-semibold px-2.5 font-mono tabular-nums text-slate-800 dark:text-neutral-100 min-w-[60px] text-center select-none">
                    {Math.round(zoomScale * 100)}%
                  </span>
                  <button
                    type="button"
                    disabled={zoomScale >= 2.0}
                    onClick={() =>
                      setZoomScale((s) =>
                        Math.min(2.0, Math.round((s + 0.1) * 100) / 100)
                      )
                    }
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-stone-100 dark:text-neutral-300 dark:hover:text-white dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    title="Przybliż"
                    aria-label="Przybliż"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                </div>

                <div className="hidden sm:block" aria-hidden="true" />
              </div>

              {isPreviewLoading ? (
                <div className="py-24 text-center text-sm text-slate-400 dark:text-neutral-500 animate-pulse">
                  Kompilacja Typst w toku...
                </div>
              ) : previewError ? (
                <div className="p-4 bg-rose-50 text-rose-700 rounded-lg text-sm border border-rose-200 dark:bg-rose-950/50 dark:border-transparent dark:text-rose-300">
                  {previewError}
                </div>
              ) : (
                <div className="max-h-[70vh] overflow-auto p-4 bg-stone-200/50 dark:bg-neutral-950 rounded-lg">
                  <div className="min-w-full w-fit flex flex-col items-center gap-6">
                    {previewResult?.svg_pages.map((svg, idx) => (
                      <div
                        key={idx}
                        className="bg-white shadow-xl rounded-sm overflow-hidden border border-slate-200/60 dark:border-transparent shrink-0"
                        style={{
                          width: `${scaledWidth}px`,
                          height: `${scaledHeight}px`,
                        }}
                      >
                        <div
                          className="w-full h-full pointer-events-none select-none [&>svg]:w-full [&>svg]:h-full [&>svg]:block"
                          dangerouslySetInnerHTML={{ __html: svg }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Modal>
        );
      })()}
    </div>
  );
};
