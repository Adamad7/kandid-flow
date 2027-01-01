import React from "react";
import { Database } from "lucide-react";
import type { CustomSectionBlock } from "../../../types";
import { Button } from "../../ui/Button";
import { Textarea } from "../../ui/Textarea";

export interface CustomSectionFormProps {
  block: CustomSectionBlock;
  onChange: (updated: CustomSectionBlock) => void;
  onImportFromKB?: () => void;
}

export const CustomSectionForm: React.FC<CustomSectionFormProps> = React.memo(
  ({ block, onChange, onImportFromKB }) => {
    const handleContentChange = (content: string) => {
      onChange({ ...block, content });
    };

    const handleItemsChange = (itemsText: string) => {
      const items = itemsText
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length > 0);
      onChange({ ...block, items });
    };

    return (
      <div className="space-y-2.5">
        <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 p-4 space-y-3">
          <Textarea
            label="Treść opisowa"
            value={block.content || ""}
            onChange={(e) => handleContentChange(e.target.value)}
            rows={3}
            placeholder="Opcjonalny tekst opisowy..."
            data-cv-field={`section-field:${block.id}:content`}
          />
          <Textarea
            label="Punkty listy (jeden w nowym wierszu)"
            value={(block.items || []).join("\n")}
            onChange={(e) => handleItemsChange(e.target.value)}
            rows={4}
            placeholder="Wpisz punkty listy..."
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
              Dodaj treść z bazy wiedzy
            </Button>
          </div>
        )}
      </div>
    );
  }
);

CustomSectionForm.displayName = "CustomSectionForm";
