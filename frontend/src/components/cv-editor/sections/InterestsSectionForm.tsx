import React from "react";
import type { InterestsSectionBlock } from "../../../types";
import { TagChipInput } from "./TagChipInput";

export interface InterestsSectionFormProps {
  block: InterestsSectionBlock;
  onChange: (updated: InterestsSectionBlock) => void;
}

export const InterestsSectionForm: React.FC<InterestsSectionFormProps> = React.memo(
  ({ block, onChange }) => {
    return (
      <div
        className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 p-4"
        data-cv-field={`section-field:${block.id}:content`}
      >
        <TagChipInput
          label="Zainteresowania"
          value={block.items || []}
          onChange={(items) => onChange({ ...block, items })}
          placeholder="Wpisz zainteresowanie i naciśnij Enter lub przecinek..."
        />
      </div>
    );
  }
);

InterestsSectionForm.displayName = "InterestsSectionForm";
