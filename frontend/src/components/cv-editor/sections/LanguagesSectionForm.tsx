import React from "react";
import { Database, Plus } from "lucide-react";
import type { LanguageItem, LanguagesSectionBlock } from "../../../types";
import { SUGGESTED_LANGUAGE_LEVELS } from "../../../lib/constants";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import {
  CVCollapsibleItem,
  useCollapsibleItems,
  type SectionFocusTarget,
} from "./CVCollapsibleItem";

export interface LanguagesSectionFormProps {
  block: LanguagesSectionBlock;
  onChange: (updated: LanguagesSectionBlock) => void;
  focusTarget?: SectionFocusTarget | null;
  onImportFromKB?: () => void;
}

export const LanguagesSectionForm: React.FC<LanguagesSectionFormProps> = React.memo(
  ({ block, onChange, focusTarget, onImportFromKB }) => {
    const items = block.items || [];
    const {
      expandedIndices,
      toggleItem,
      expandItem,
      swapExpanded,
      confirmAndRemove,
    } = useCollapsibleItems(focusTarget);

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

    const handleMoveUp = (index: number) => {
      if (index <= 0) return;
      const newItems = [...items];
      const temp = newItems[index - 1];
      newItems[index - 1] = newItems[index];
      newItems[index] = temp;
      swapExpanded(index, index - 1);
      onChange({ ...block, items: newItems });
    };

    const handleMoveDown = (index: number) => {
      if (index >= items.length - 1) return;
      const newItems = [...items];
      const temp = newItems[index + 1];
      newItems[index + 1] = newItems[index];
      newItems[index] = temp;
      swapExpanded(index, index + 1);
      onChange({ ...block, items: newItems });
    };

    const handleRemoveItem = (index: number, anchorEl: HTMLElement | null) => {
      const lang = items[index];
      const label =
        [lang?.name, lang?.level].filter(Boolean).join(" — ") ||
        `Język #${index + 1}`;
      void confirmAndRemove(index, label, anchorEl, () => {
        onChange({
          ...block,
          items: items.filter((_, i) => i !== index),
        });
      });
    };

    const handleAddItem = () => {
      const newItem: LanguageItem = {
        name: "",
        level: "",
      };
      const nextIndex = items.length;
      onChange({
        ...block,
        items: [...items, newItem],
      });
      expandItem(nextIndex);
    };

    return (
      <div className="space-y-2.5">
        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-neutral-800 px-4 py-6 text-center text-xs text-slate-400 dark:text-neutral-500">
            Brak języków. Dodaj pierwszy język poniżej.
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((lang, idx) => {
              const title = [lang.name, lang.level].filter(Boolean).join(" — ");

              return (
                <CVCollapsibleItem
                  key={idx}
                  dataField={`section-item:${block.id}:${idx}`}
                  title={title}
                  fallbackTitle={`Język #${idx + 1}`}
                  isExpanded={expandedIndices.has(idx)}
                  canMoveUp={idx > 0}
                  canMoveDown={idx < items.length - 1}
                  onToggle={() => toggleItem(idx)}
                  onMoveUp={() => handleMoveUp(idx)}
                  onMoveDown={() => handleMoveDown(idx)}
                  onRemove={(el) => handleRemoveItem(idx, el)}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="Nazwa języka"
                      value={lang.name}
                      onChange={(e) =>
                        handleUpdateItem(idx, "name", e.target.value)
                      }
                      placeholder="np. Angielski, Niemiecki"
                      required
                    />
                    <div>
                      <Input
                        label="Poziom biegłości"
                        value={lang.level}
                        onChange={(e) =>
                          handleUpdateItem(idx, "level", e.target.value)
                        }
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
                </CVCollapsibleItem>
              );
            })}
          </div>
        )}

        <div className="pt-1 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={handleAddItem}
            className="text-xs h-8 text-brand-600 dark:text-brand-400 border-brand-200 dark:border-transparent dark:bg-neutral-800 dark:hover:bg-neutral-700 hover:bg-brand-50 rounded-xl font-semibold"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Dodaj pusty język
          </Button>
          {onImportFromKB && (
            <Button
              size="sm"
              variant="outline"
              onClick={onImportFromKB}
              className="text-xs h-8 text-slate-700 dark:text-neutral-200 border-slate-200 dark:border-transparent dark:bg-neutral-800 dark:hover:bg-neutral-700 hover:bg-stone-100 rounded-xl font-semibold"
            >
              <Database className="h-3.5 w-3.5 mr-1.5 text-brand-600 dark:text-brand-400" />
              Dodaj język z bazy wiedzy
            </Button>
          )}
        </div>
      </div>
    );
  }
);

LanguagesSectionForm.displayName = "LanguagesSectionForm";
