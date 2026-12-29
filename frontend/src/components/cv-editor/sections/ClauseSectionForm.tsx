import React from "react";
import type { ClauseSectionBlock } from "../../../types";
import { Textarea } from "../../ui/Textarea";

export interface ClauseSectionFormProps {
  block: ClauseSectionBlock;
  onChange: (updated: ClauseSectionBlock) => void;
}

export const ClauseSectionForm: React.FC<ClauseSectionFormProps> = React.memo(
  ({ block, onChange }) => {
    return (
      <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 p-4">
        <Textarea
          label="Treść klauzuli RODO"
          value={block.content || ""}
          onChange={(e) => onChange({ ...block, content: e.target.value })}
          rows={4}
          placeholder="Treść klauzuli o przetwarzaniu danych osobowych..."
          data-cv-field={`section-field:${block.id}:content`}
        />
      </div>
    );
  }
);

ClauseSectionForm.displayName = "ClauseSectionForm";
