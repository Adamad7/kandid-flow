import React from "react";
import { Database } from "lucide-react";
import type { InterestsSectionBlock } from "../../../types";
import { Button } from "../../ui/Button";
import { TagChipInput } from "./TagChipInput";

export interface InterestsSectionFormProps {
  block: InterestsSectionBlock;
  onChange: (updated: InterestsSectionBlock) => void;
  onImportFromKB?: () => void;
}

export const InterestsSectionForm: React.FC<InterestsSectionFormProps> = React.memo(
  ({ block, onChange, onImportFromKB }) => {
    return (
      <div className="space-y-2.5">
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
        {onImportFromKB && (
          <div className="pt-1">
            <Button
              size="sm"
              variant="outline"
              onClick={onImportFromKB}
              className="text-xs h-8 text-slate-700 dark:text-neutral-200 border-slate-200 dark:border-transparent dark:bg-neutral-800 dark:hover:bg-neutral-700 hover:bg-stone-100 rounded-xl font-semibold"
            >
              <Database className="h-3.5 w-3.5 mr-1.5 text-brand-600 dark:text-brand-400" />
              Dodaj zainteresowania z bazy wiedzy
            </Button>
          </div>
        )}
      </div>
    );
  }
);

InterestsSectionForm.displayName = "InterestsSectionForm";
