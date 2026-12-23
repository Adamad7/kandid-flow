import React from "react";
import { Trash2, Plus } from "lucide-react";
import type { LanguageItem, LanguagesSectionBlock } from "../../../types";
import { SUGGESTED_LANGUAGE_LEVELS } from "../../../lib/constants";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";

export interface LanguagesSectionFormProps {
  block: LanguagesSectionBlock;
  onChange: (updated: LanguagesSectionBlock) => void;
}

export const LanguagesSectionForm: React.FC<LanguagesSectionFormProps> = React.memo(
  ({ block, onChange }) => {
    const items = block.items || [];

    const handleUpdateItem = <K extends keyof LanguageItem>(
      index: number,
      field: K,
      value: LanguageItem[K]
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
      const newItem: LanguageItem = {
        name: "",
        level: "",
      };
      onChange({
        ...block,
        items: [...items, newItem],
      });
    };

    return (
      <div className="space-y-4">
        <div className="divide-y divide-slate-100 dark:divide-neutral-800/80">
          {items.map((lang, idx) => (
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
                    {lang.name || `Język #${idx + 1}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveItem(idx)}
                  className="p-1.5 text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer transition-colors"
                  title="Usuń język"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Input
                  label="Nazwa języka"
                  value={lang.name}
                  onChange={(e) => handleUpdateItem(idx, "name", e.target.value)}
                  placeholder="np. Angielski, Niemiecki"
                  required
                />
                <div>
                  <Input
                    label="Poziom biegłości"
                    value={lang.level}
                    onChange={(e) => handleUpdateItem(idx, "level", e.target.value)}
                    placeholder="np. C1, B2, Średniozaawansowany, Biegły"
                    required
                  />
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {SUGGESTED_LANGUAGE_LEVELS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleUpdateItem(idx, "level", preset)}
                        className="px-2 py-0.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-transparent bg-stone-50 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 hover:text-brand-600 dark:hover:text-brand-400 hover:border-brand-400 dark:hover:bg-neutral-700 transition-colors cursor-pointer shadow-none"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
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
            Dodaj język
          </Button>
        </div>
      </div>
    );
  }
);

LanguagesSectionForm.displayName = "LanguagesSectionForm";
