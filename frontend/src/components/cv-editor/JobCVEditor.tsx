import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  ExternalLink,
  Loader2,
  MapPin,
  Building2,
} from "lucide-react";
import { api } from "../../lib/api";
import type {
  CVLayoutSchema,
  CVRefineBlockRequest,
  CVRefineBlockResponse,
  CVRefineTurn,
  CVVersionRead,
  CVVersionUpdate,
  CVVisualAuditResponse,
  CandidateSectionBlock,
  JobOfferRead,
  JobOfferSummaryRead,
} from "../../types";
import { Modal } from "../ui/Modal";
import { CVEditor } from "./CVEditor";
import { normalizeLayoutSchema } from "./sectionTemplates";

export interface JobCVEditorProps {
  initialVersion: CVVersionRead;
  job: JobOfferSummaryRead | JobOfferRead;
  backLabel?: string;
  onBack: () => void;
}

export const JobCVEditor: React.FC<JobCVEditorProps> = ({
  initialVersion,
  job,
  backLabel = "Wróć do ofert",
  onBack,
}) => {
  const [currentVersion, setCurrentVersion] =
    useState<CVVersionRead>(initialVersion);
  const [allVersions, setAllVersions] = useState<CVVersionRead[]>([
    initialVersion,
  ]);
  const [isOfferModalOpen, setIsOfferModalOpen] = useState(false);
  const [fullJobOffer, setFullJobOffer] = useState<JobOfferRead | null>(() =>
    "raw_payload" in job ? job : null
  );
  const [isLoadingOffer, setIsLoadingOffer] = useState(false);

  const handleOpenOfferModal = useCallback(async () => {
    setIsOfferModalOpen(true);
    if (fullJobOffer && fullJobOffer.id === job.id) return;
    try {
      setIsLoadingOffer(true);
      const fetched = await api.jobs.get(job.id);
      setFullJobOffer(fetched);
    } catch {
      // Keep summary data visible if full fetch fails
    } finally {
      setIsLoadingOffer(false);
    }
  }, [fullJobOffer, job.id]);

  const loadVersions = useCallback(async () => {
    try {
      const data = await api.cv.listVersions(job.id);
      if (data.length > 0) {
        setAllVersions(data);
      }
    } catch {
      // ignore fetch error; initialVersion remains active
    }
  }, [job.id]);

  useEffect(() => {
    loadVersions();
  }, [loadVersions]);

  const initialLayoutSchema = useMemo(
    () =>
      normalizeLayoutSchema(currentVersion.layout_schema, {
        fallbackLanguage: currentVersion.language === "en" ? "en" : "pl",
        fallbackJobTitle: job.role_title ?? null,
      }),
    [currentVersion.id, currentVersion.layout_schema, currentVersion.language, job.role_title]
  );

  const handleSave = useCallback(
    async (layoutSchema: CVLayoutSchema) => {
      const updateData: CVVersionUpdate = {
        layout_schema: layoutSchema,
        change_summary:
          currentVersion.change_summary ||
          `Zmiany w wersji v${currentVersion.version_number}`,
      };

      const updated = await api.cv.updateVersion(currentVersion.id, updateData);
      setCurrentVersion(updated);
      setAllVersions((prev) =>
        prev.map((v) => (v.id === updated.id ? updated : v))
      );
      return true;
    },
    [
      currentVersion.id,
      currentVersion.version_number,
      currentVersion.change_summary,
    ]
  );

  const handleRefineBlock = useCallback(
    async (
      blockId: string,
      instruction: string,
      currentBlock: CandidateSectionBlock | null,
      options?: {
        previewOnly?: boolean;
        itemIndex?: number | null;
        conversationHistory?: CVRefineTurn[];
      }
    ): Promise<CVRefineBlockResponse> => {
      const req: CVRefineBlockRequest = {
        block_id: blockId,
        instruction,
        current_block: currentBlock,
        preview_only: options?.previewOnly ?? false,
        item_index: options?.itemIndex ?? null,
        conversation_history: options?.conversationHistory ?? [],
      };
      const res = await api.cv.refineBlock(currentVersion.id, req);
      if (res.version) {
        setCurrentVersion(res.version);
        setAllVersions((prev) =>
          prev.map((v) => (v.id === res.version!.id ? res.version! : v))
        );
      }
      return res;
    },
    [currentVersion.id]
  );

  const handleRunVisualAudit = useCallback(
    async (layoutSchema: CVLayoutSchema): Promise<CVVisualAuditResponse> => {
      return api.cv.auditVisual(currentVersion.id, {
        layout_schema: layoutSchema,
      });
    },
    [currentVersion.id]
  );

  const pdfFileName = useMemo(() => {
    const safeTitle = (job.role_title || "cv")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_");
    return `CV_${safeTitle}_v${currentVersion.version_number}.pdf`;
  }, [job.role_title, currentVersion.version_number]);

  const headerTitleSlot = (
    <div className="truncate">
      <h2 className="font-bold text-slate-900 dark:text-white text-sm truncate flex items-center gap-2">
        <span className="truncate">
          {currentVersion.title || job.role_title || "CV bez tytułu"}
        </span>
        <span className="text-slate-400 dark:text-neutral-500 font-normal shrink-0">
          w
        </span>
        <span className="text-slate-700 dark:text-neutral-300 font-semibold truncate">
          {job.company_name}
        </span>
      </h2>
    </div>
  );

  const headerControlsSlot = (
    <div className="flex items-center gap-2 shrink-0">
      <button
        type="button"
        onClick={handleOpenOfferModal}
        title="Podgląd treści oferty pracy"
        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-transparent bg-stone-50 dark:bg-neutral-800 text-slate-700 dark:text-neutral-200 hover:bg-brand-50 hover:text-brand-700 hover:border-brand-300 dark:hover:bg-neutral-700 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
      >
        <Briefcase className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400 shrink-0" />
        <span className="hidden sm:inline">Treść oferty</span>
      </button>

      <div className="hidden md:flex items-center gap-1.5">
        <label
          htmlFor="cv-version-select"
          className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400 uppercase whitespace-nowrap"
        >
          Wersja:
        </label>
        <select
          id="cv-version-select"
          value={currentVersion.id}
          onChange={(e) => {
            const selected = allVersions.find((v) => v.id === e.target.value);
            if (selected) {
              setCurrentVersion(selected);
            }
          }}
          className="h-8 rounded-xl border border-slate-200 dark:border-transparent bg-stone-50 dark:bg-neutral-950 px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-neutral-200 shadow-none outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950 focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40 transition-colors cursor-pointer"
        >
          {allVersions.map((v) => (
            <option
              key={v.id}
              value={v.id}
              className="bg-white text-slate-900 dark:bg-neutral-900 dark:text-white"
            >
              {v.title ? `${v.title} (v${v.version_number})` : `v${v.version_number}`}{" "}
              {v.is_active ? "(aktywna)" : ""}{" "}
              {v.change_summary ? `— ${v.change_summary}` : ""}
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  const activeOffer = fullJobOffer && fullJobOffer.id === job.id ? fullJobOffer : job;
  const offerDescription =
    fullJobOffer && fullJobOffer.id === job.id
      ? fullJobOffer.raw_payload?.description_text?.trim() || ""
      : "";
  const structured = activeOffer.structured_data;

  return (
    <>
      <CVEditor
        key={currentVersion.id}
        initialLayoutSchema={initialLayoutSchema}
        backLabel={backLabel}
        onBack={onBack}
        headerTitleSlot={headerTitleSlot}
        headerControlsSlot={headerControlsSlot}
        suggestedJobTitle={job.role_title}
        jobOfferId={job.id}
        pdfFileName={pdfFileName}
        autoSave={true}
        onSave={handleSave}
        onRefineBlock={handleRefineBlock}
        onRunVisualAudit={handleRunVisualAudit}
        generationWarnings={currentVersion.generation_warnings ?? []}
      />

      <Modal
        isOpen={isOfferModalOpen}
        onClose={() => setIsOfferModalOpen(false)}
        title={activeOffer.role_title || "Treść oferty pracy"}
        description={activeOffer.company_name || undefined}
        maxWidth="3xl"
      >
        <div className="space-y-5">
          {/* Metadata strip */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {activeOffer.company_name && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-200 font-medium">
                <Building2 className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                {activeOffer.company_name}
              </span>
            )}
            {activeOffer.locations && activeOffer.locations.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-200 font-medium">
                <MapPin className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                {activeOffer.locations.join(", ")}
              </span>
            )}
            {activeOffer.source_url && (
              <a
                href={activeOffer.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-50 dark:bg-brand-950/50 text-brand-700 dark:text-brand-300 font-semibold hover:underline"
              >
                <span>Otwórz oryginał</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          {/* Structured summary & tech stack */}
          {structured && (
            <div className="space-y-3 pt-3 border-t border-stone-200/70 dark:border-neutral-800">
              {structured.role_summary && (
                <p className="text-xs leading-relaxed text-slate-700 dark:text-neutral-200">
                  {structured.role_summary}
                </p>
              )}

              {structured.tech_stack && structured.tech_stack.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                    Stack technologiczny
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {structured.tech_stack.map((tech, idx) => (
                      <span
                        key={idx}
                        className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-brand-50 text-brand-700 dark:bg-brand-950/50 dark:text-brand-300"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {structured.must_have && structured.must_have.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                    Wymagania obowiązkowe (Must-have)
                  </h4>
                  <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700 dark:text-neutral-300">
                    {structured.must_have.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {structured.nice_to_have && structured.nice_to_have.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                    Mile widziane (Nice-to-have)
                  </h4>
                  <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700 dark:text-neutral-300">
                    {structured.nice_to_have.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Full Raw Description */}
          <div className="space-y-2 pt-3 border-t border-stone-200/70 dark:border-neutral-800">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
              Pełna treść ogłoszenia
            </h4>
            {isLoadingOffer ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-neutral-400">
                <Loader2 className="h-4 w-4 animate-spin text-brand-600 dark:text-brand-400" />
                <span>Wczytywanie treści oferty...</span>
              </div>
            ) : offerDescription ? (
              <div className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-neutral-200 max-h-[45vh] overflow-y-auto pr-1">
                {offerDescription}
              </div>
            ) : (
              <p className="text-xs text-slate-400 dark:text-neutral-500">
                Brak zapisanej pełnej treści ogłoszenia dla tej oferty.
              </p>
            )}
          </div>
        </div>
      </Modal>
    </>
  );
};
