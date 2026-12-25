import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import type {
  BaseCVPresetCreate,
  BaseCVPresetRead,
  BaseCVPresetUpdate,
  CandidateContactInfo,
  CVLayoutSchema,
} from "../../types";
import { useToast } from "../ui/FeedbackProvider";
import { CVEditor } from "../cv-editor/CVEditor";
import {
  createDefaultPresetLayout,
  normalizeLayoutSchema,
} from "../cv-editor/sectionTemplates";

export interface PresetCVEditorProps {
  /** Existing preset to edit, or null to create a brand-new base template */
  preset: BaseCVPresetRead | null;
  onBack: () => void;
  onSaved?: (saved: BaseCVPresetRead) => void;
}

export const PresetCVEditor: React.FC<PresetCVEditorProps> = ({
  preset,
  onBack,
  onSaved,
}) => {
  const toast = useToast();
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [activePreset, setActivePreset] = useState<BaseCVPresetRead | null>(
    preset
  );
  const [title, setTitle] = useState<string>(preset?.title ?? "");
  const [language, setLanguage] = useState<"pl" | "en">(
    preset?.language === "en" ? "en" : "pl"
  );
  const [prefillCandidate, setPrefillCandidate] = useState<{
    fullName?: string | null;
    contactInfo?: CandidateContactInfo | null;
  } | null>(null);

  // When creating a new preset, focus the title input and fetch candidate profile for realistic preview
  useEffect(() => {
    if (preset !== null) return;

    titleInputRef.current?.focus();

    let cancelled = false;
    api.candidate
      .get()
      .then((profile) => {
        if (!cancelled) {
          setPrefillCandidate({
            fullName: profile.full_name,
            contactInfo: profile.contact_info,
          });
        }
      })
      .catch(() => {
        // Fallback defaults in CVEditor will be used
      });

    return () => {
      cancelled = true;
    };
  }, [preset]);

  const initialLayoutSchema = useMemo<CVLayoutSchema>(() => {
    if (preset) {
      return normalizeLayoutSchema(preset.layout_schema, {
        fallbackLanguage: preset.language === "en" ? "en" : "pl",
      });
    }
    return createDefaultPresetLayout("pl");
  }, [preset]);

  const handleSave = useCallback(
    async (layoutSchema: CVLayoutSchema): Promise<boolean> => {
      const trimmedTitle = title.trim();
      if (!trimmedTitle) {
        toast.warning("Proszę podać nazwę szablonu bazowego.");
        titleInputRef.current?.focus();
        return false;
      }

      const syncedLayout: CVLayoutSchema = {
        ...layoutSchema,
        language,
      };

      if (activePreset) {
        const updatePayload: BaseCVPresetUpdate = {
          title: trimmedTitle,
          language,
          layout_schema: syncedLayout,
        };
        const updated = await api.presets.update(activePreset.id, updatePayload);
        setActivePreset(updated);
        onSaved?.(updated);
        return true;
      }

      const createPayload: BaseCVPresetCreate = {
        title: trimmedTitle,
        language,
        layout_schema: syncedLayout,
      };
      const created = await api.presets.create(createPayload);
      setActivePreset(created);
      onSaved?.(created);
      toast.success("Utworzono nowy szablon bazowy.");
      return true;
    },
    [activePreset, language, onSaved, title, toast]
  );

  const pdfFileName = useMemo(() => {
    const safeTitle = (title.trim() || "nowy_szablon")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_");
    return `Szablon_${safeTitle}.pdf`;
  }, [title]);

  const headerTitleSlot = (
    <div className="flex items-center gap-2.5 min-w-0">
      <input
        ref={titleInputRef}
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={100}
        placeholder="Nazwa szablonu (np. Senior Flutter Developer)"
        aria-label="Nazwa szablonu bazowego"
        className="h-8 w-full max-w-sm rounded-xl border border-slate-200/80 dark:border-transparent bg-stone-50 dark:bg-neutral-950 px-3 text-sm font-bold text-slate-900 dark:text-white placeholder:font-normal placeholder:text-slate-400 dark:placeholder:text-neutral-500 shadow-none outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors"
      />
      <span className="hidden sm:inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold bg-brand-50 text-brand-700 border border-brand-200/70 dark:bg-brand-950/60 dark:text-brand-300 dark:border-transparent shrink-0">
        {activePreset ? "Szablon bazowy" : "Nowy szablon"}
      </span>
    </div>
  );

  const headerControlsSlot = (
    <div className="hidden sm:flex items-center gap-1.5">
      <label
        htmlFor="preset-language-select"
        className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400 uppercase whitespace-nowrap"
      >
        Język:
      </label>
      <select
        id="preset-language-select"
        value={language}
        onChange={(e) => setLanguage(e.target.value === "en" ? "en" : "pl")}
        className="h-8 rounded-xl border border-slate-200 dark:border-transparent bg-stone-50 dark:bg-neutral-950 px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-neutral-200 shadow-none outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
      >
        <option
          value="pl"
          className="bg-white text-slate-900 dark:bg-neutral-900 dark:text-white"
        >
          Polski (PL)
        </option>
        <option
          value="en"
          className="bg-white text-slate-900 dark:bg-neutral-900 dark:text-white"
        >
          English (EN)
        </option>
      </select>
    </div>
  );

  return (
    <CVEditor
      initialLayoutSchema={initialLayoutSchema}
      language={language}
      backLabel="Wróć do Moich CV"
      onBack={onBack}
      headerTitleSlot={headerTitleSlot}
      headerControlsSlot={headerControlsSlot}
      jobOfferId={null}
      pdfFileName={pdfFileName}
      autoSave={Boolean(activePreset)}
      autoSaveKey={`${title}|${language}`}
      saveLabel="Utwórz szablon"
      onSave={handleSave}
      prefillCandidate={prefillCandidate}
    />
  );
};
