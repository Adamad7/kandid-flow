import React, { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import type {
  CVLayoutSchema,
  CVRefineBlockRequest,
  CVVersionRead,
  CVVersionUpdate,
  CandidateSectionBlock,
  JobOfferRead,
  JobOfferSummaryRead,
} from "../../types";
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
        change_summary: `Zmiany w wersji v${currentVersion.version_number}`,
      };

      const updated = await api.cv.updateVersion(currentVersion.id, updateData);
      setCurrentVersion(updated);
      setAllVersions((prev) =>
        prev.map((v) => (v.id === updated.id ? updated : v))
      );
      return true;
    },
    [currentVersion.id, currentVersion.version_number]
  );

  const handleRefineBlock = useCallback(
    async (
      blockId: string,
      instruction: string,
      currentBlock: CandidateSectionBlock | null
    ): Promise<CandidateSectionBlock> => {
      const req: CVRefineBlockRequest = {
        block_id: blockId,
        instruction,
        current_block: currentBlock,
      };
      const res = await api.cv.refineBlock(currentVersion.id, req);
      if (res.version) {
        setCurrentVersion(res.version);
        setAllVersions((prev) =>
          prev.map((v) => (v.id === res.version!.id ? res.version! : v))
        );
      }
      return res.refined_block;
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
  );

  return (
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
      saveLabel="Zapisz"
      onSave={handleSave}
      onRefineBlock={handleRefineBlock}
    />
  );
};
