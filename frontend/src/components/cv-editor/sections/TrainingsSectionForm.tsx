import React from "react";
import { Trash2, Plus } from "lucide-react";
import type { TrainingItem, TrainingsSectionBlock } from "../../../types";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { Textarea } from "../../ui/Textarea";
import { DateInput } from "../../ui/DateInput";

export interface TrainingsSectionFormProps {
  block: TrainingsSectionBlock;
  onChange: (updated: TrainingsSectionBlock) => void;
}

export const TrainingsSectionForm: React.FC<TrainingsSectionFormProps> = React.memo(
  ({ block, onChange }) => {
    const items = block.items || [];

    const handleUpdateItem = <K extends keyof TrainingItem>(
      index: number,
      field: K,
      value: TrainingItem[K]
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
      const newItem: TrainingItem = {
        name: "",
        organizer: "",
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
          {items.map((trn, idx) => (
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
                    {trn.name || `Szkolenie #${idx + 1}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveItem(idx)}
                  className="p-1.5 text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer transition-colors"
                  title="Usuń szkolenie"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <Input
                label="Nazwa szkolenia"
                value={trn.name}
                onChange={(e) => handleUpdateItem(idx, "name", e.target.value)}
                required
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2">
                  <Input
                    label="Organizator"
                    value={trn.organizer}
                    onChange={(e) => handleUpdateItem(idx, "organizer", e.target.value)}
                    placeholder="np. Udemy, Sages, Coursera"
                  />
                </div>
                <div className="sm:col-span-1">
                  <DateInput
                    label="Data ukończenia"
                    value={trn.date}
                    onChange={(val) => handleUpdateItem(idx, "date", val)}
                  />
                </div>
              </div>

              <Textarea
                label="Opis"
                value={trn.description}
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
            Dodaj szkolenie
          </Button>
        </div>
      </div>
    );
  }
);

TrainingsSectionForm.displayName = "TrainingsSectionForm";
