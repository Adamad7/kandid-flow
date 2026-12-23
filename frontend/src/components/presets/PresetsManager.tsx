import React, { useEffect, useState } from "react";
import {
  Plus,
  Trash2,
  Edit2,
  Eye,
  Layers,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "../../lib/api";
import type { BaseCVPresetRead, CVPreviewResponse } from "../../types";
import { Button } from "../ui/Button";
import {
  toAnchorRect,
  useConfirm,
  useToast,
  type AnchorRect,
} from "../ui/FeedbackProvider";
import { Modal } from "../ui/Modal";
import { Badge } from "../ui/Badge";

export interface PresetsManagerProps {
  onCreatePreset: () => void;
  onEditPreset: (preset: BaseCVPresetRead) => void;
  refreshTrigger?: number;
}

export const PresetsManager: React.FC<PresetsManagerProps> = ({
  onCreatePreset,
  onEditPreset,
  refreshTrigger = 0,
}) => {
  const [presets, setPresets] = useState<BaseCVPresetRead[]>([]);
  const confirm = useConfirm();
  const toast = useToast();
  const [isLoading, setIsLoading] = useState(true);

  // Preview Modal State
  const [previewPreset, setPreviewPreset] = useState<BaseCVPresetRead | null>(
    null
  );
  const [previewResult, setPreviewResult] = useState<CVPreviewResponse | null>(
    null
  );
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState(1);

  const fetchPresets = async () => {
    try {
      setIsLoading(true);
      const data = await api.presets.list();
      setPresets(data);
    } catch {
      // ignore
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchPresets();
  }, [refreshTrigger]);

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
        } catch {
          toast.error("Nie udało się usunąć szablonu.");
        }
      },
    });
  };

  const handleOpenPreview = async (preset: BaseCVPresetRead) => {
    setPreviewPreset(preset);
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

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-none dark:border-transparent dark:bg-neutral-900 kf-panel-glow">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-neutral-100">
            Szablony bazowe CV (Archetypy ról)
          </h2>
          <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1">
            Zdefiniuj gotowe profile stanowiskowe (np. Flutter Developer, DevOps, Fullstack) w głównym edytorze CV z podglądem Typst na żywo
          </p>
        </div>

        <Button
          variant="primary"
          onClick={onCreatePreset}
          className="font-semibold shadow-none rounded-xl whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4 mr-1.5" />
          Nowy szablon
        </Button>
      </div>

      {/* Grid of Presets */}
      {isLoading ? (
        <div className="py-12 text-center text-sm text-slate-400 dark:text-neutral-500 animate-pulse">
          Ładowanie szablonów bazowych...
        </div>
      ) : presets.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-2xl border-2 border-dashed border-slate-200 dark:border-transparent dark:bg-neutral-900 shadow-none">
          <Layers className="h-10 w-10 text-slate-300 dark:text-neutral-600 mx-auto mb-3" />
          <h3 className="text-sm font-semibold text-slate-800 dark:text-neutral-200">
            Brak szablonów bazowych
          </h3>
          <p className="text-xs text-slate-500 dark:text-neutral-400 max-w-sm mx-auto mt-1 mb-4">
            Stwórz pierwszy szablon stanowiskowy, aby AI mogło sprofilować Twoje CV bezpośrednio pod konkretne domeny technologiczne.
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {presets.map((p) => {
            const layout = p.layout_schema;
            const rawSections = Array.isArray(layout)
              ? layout
              : layout?.sections || [];
            const contentSections = rawSections.filter(
              (s) => s.type !== "pagebreak"
            );
            const sectionCount = contentSections.length;

            return (
              <div
                key={p.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-6 shadow-none hover:border-slate-300 dark:hover:border-neutral-700 transition-colors flex flex-col justify-between dark:border-transparent dark:bg-neutral-900 kf-panel-glow"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <h3 className="font-bold text-slate-900 dark:text-neutral-100 text-base line-clamp-1">
                      {p.title}
                    </h3>
                    <Badge variant={p.language === "pl" ? "default" : "secondary"}>
                      {p.language.toUpperCase()}
                    </Badge>
                  </div>

                  <p className="text-xs text-slate-500 dark:text-neutral-400 mb-4">
                    Zmodyfikowano:{" "}
                    {new Date(p.updated_at).toLocaleDateString("pl-PL")}
                  </p>

                  {/* Badges of sections */}
                  <div className="flex flex-wrap gap-1.5">
                    {contentSections.slice(0, 4).map((s, idx) => (
                      <span
                        key={s.id || idx}
                        className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 border border-slate-200/80 dark:bg-neutral-800 dark:text-neutral-300 dark:border-transparent"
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

                {/* Actions */}
                <div className="pt-4 mt-4 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onEditPreset(p)}
                    className="text-xs flex-1 rounded-xl font-semibold shadow-none"
                  >
                    <Edit2 className="h-3.5 w-3.5 mr-1" />
                    Edytuj w edytorze CV
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleOpenPreview(p)}
                    className="text-xs px-2.5 rounded-xl border-2 border-brand-600 text-brand-600 dark:border-brand-500 dark:text-brand-400 font-semibold shadow-none"
                    title="Szybki podgląd Typst"
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </Button>

                  <button
                    type="button"
                    onClick={(e) =>
                      handleDeletePreset(p, toAnchorRect(e.currentTarget))
                    }
                    className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:text-neutral-500 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 rounded-xl transition-colors cursor-pointer"
                    title="Usuń szablon"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Live SVG Preview Modal for Quick Preview */}
      {previewPreset && (
        <Modal
          isOpen={!!previewPreset}
          onClose={() => setPreviewPreset(null)}
          title={`Podgląd Typst: ${previewPreset.title}`}
          maxWidth="4xl"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between bg-stone-100 dark:bg-neutral-800 px-4 py-2 rounded-lg">
              <span className="text-xs text-slate-600 dark:text-neutral-300">
                Silnik Typst kompiluje layout do wektorów SVG dla każdej strony.
              </span>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const toEdit = previewPreset;
                    setPreviewPreset(null);
                    onEditPreset(toEdit);
                  }}
                  className="text-xs h-7"
                >
                  <Edit2 className="h-3 w-3 mr-1" />
                  Otwórz w edytorze
                </Button>
                <div className="flex items-center bg-white dark:bg-neutral-900 rounded-md border border-slate-200 dark:border-transparent">
                  <button
                    type="button"
                    onClick={() =>
                      setZoomScale((s) => Math.max(0.5, s - 0.1))
                    }
                    className="p-1 text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white cursor-pointer"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-xs px-2 font-mono dark:text-neutral-200">
                    {Math.round(zoomScale * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setZoomScale((s) => Math.min(1.5, s + 0.1))
                    }
                    className="p-1 text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white cursor-pointer"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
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
              <div className="max-h-[70vh] overflow-auto flex flex-col items-center gap-6 p-4 bg-stone-200/50 dark:bg-neutral-950 rounded-lg">
                {previewResult?.svg_pages.map((svg, idx) => (
                  <div
                    key={idx}
                    className="bg-white shadow-xl rounded-sm transition-transform duration-200"
                    style={{
                      transform: `scale(${zoomScale})`,
                      transformOrigin: "top center",
                    }}
                  >
                    <div
                      className="pointer-events-none select-none"
                      dangerouslySetInnerHTML={{ __html: svg }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};
