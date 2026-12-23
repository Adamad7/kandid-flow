import React from "react";
import { Trash2, Plus } from "lucide-react";
import type { AchievementItem, AchievementsSectionBlock } from "../../../types";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { Textarea } from "../../ui/Textarea";
import { DateInput } from "../../ui/DateInput";

export interface AchievementsSectionFormProps {
  block: AchievementsSectionBlock;
  onChange: (updated: AchievementsSectionBlock) => void;
}

export const AchievementsSectionForm: React.FC<AchievementsSectionFormProps> = React.memo(
  ({ block, onChange }) => {
    const items = block.items || [];

    const handleUpdateItem = <K extends keyof AchievementItem>(
      index: number,
      field: K,
      value: AchievementItem[K]
    ) => {
      const newItems = [...items];
      if (newItems[index]) {
        newItems[index] = { ...newItems[index], [field]: value };
        onChange({ ...block, items: newItems });
      }
    };

    const handleRemoveItem = (index: number) => {
      onChange({
        ...block,
        items: items.filter((_, i) => i !== index),
      });
    };

    const handleAddItem = () => {
      const newItem: AchievementItem = {
        title: "",
        issuer: "",
        date: "",
        description: "",
      };
      onChange({
        ...block,
        items: [...items, newItem],
      });
    };

    return (
      <div className="space-y-4">
        <div className="divide-y divide-slate-100 dark:divide-neutral-800/80">
          {items.map((ach, idx) => (
            <div
              key={idx}
              data-cv-field={`section-item:${block.id}:${idx}`}
              className="py-4 first:pt-0 last:pb-0 text-xs space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-brand-50 dark:bg-brand-950/50 text-[11px] font-bold text-brand-700 dark:text-brand-300 shrink-0">
                    {idx + 1}
                  </span>
                  <span className="font-semibold text-sm text-slate-800 dark:text-neutral-100 truncate">
                    {ach.title || `Osiągnięcie #${idx + 1}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveItem(idx)}
                  className="p-1.5 text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer transition-colors"
                  title="Usuń osiągnięcie"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <Input
                label="Tytuł osiągnięcia"
                value={ach.title}
                onChange={(e) => handleUpdateItem(idx, "title", e.target.value)}
                required
              />
              <Input
                label="Instytucja / Konkurs"
                value={ach.issuer}
                onChange={(e) => handleUpdateItem(idx, "issuer", e.target.value)}
                placeholder="np. Tech Summit Polska, Uczelnia"
              />
              <div className="w-full sm:w-1/3">
                <DateInput
                  label="Data"
                  value={ach.date}
                  onChange={(val) => handleUpdateItem(idx, "date", val)}
                />
              </div>
              <Textarea
                label="Opis"
                value={ach.description}
                onChange={(e) => handleUpdateItem(idx, "description", e.target.value)}
                rows={2}
              />
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-neutral-800/80">
          <Button
            size="sm"
            variant="outline"
            onClick={handleAddItem}
            className="text-xs h-8 text-brand-600 dark:text-brand-400 border-brand-200 dark:border-transparent dark:bg-neutral-800 dark:hover:bg-neutral-700 hover:bg-brand-50 rounded-xl font-semibold"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Dodaj osiągnięcie
          </Button>
        </div>
      </div>
    );
  }
);

AchievementsSectionForm.displayName = "AchievementsSectionForm";
