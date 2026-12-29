import React from "react";
import type { SummarySectionBlock } from "../../../types";
import { Textarea } from "../../ui/Textarea";

export interface SummarySectionFormProps {
  block: SummarySectionBlock;
  onChange: (updated: SummarySectionBlock) => void;
}

export const SummarySectionForm: React.FC<SummarySectionFormProps> = React.memo(
  ({ block, onChange }) => {
    return (
      <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 p-4">
        <Textarea
          label="Treść podsumowania"
          value={block.content || ""}
          onChange={(e) => onChange({ ...block, content: e.target.value })}
          rows={5}
          placeholder="Wprowadź treść podsumowania zawodowego..."
          data-cv-field={`section-field:${block.id}:content`}
        />
      </div>
    );
  }
);

SummarySectionForm.displayName = "SummarySectionForm";
