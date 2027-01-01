import React from "react";
import { Database, Plus } from "lucide-react";
import type { EducationItem, EducationSectionBlock } from "../../../types";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { DateInput } from "../../ui/DateInput";
import {
  CVCollapsibleItem,
  useCollapsibleItems,
  type SectionFocusTarget,
} from "./CVCollapsibleItem";

export interface EducationSectionFormProps {
  block: EducationSectionBlock;
  onChange: (updated: EducationSectionBlock) => void;
  focusTarget?: SectionFocusTarget | null;
  onImportFromKB?: () => void;
}

export const EducationSectionForm: React.FC<EducationSectionFormProps> = React.memo(
  ({ block, onChange, focusTarget, onImportFromKB }) => {
    const items = block.items || [];
    const {
      expandedIndices,
      toggleItem,
      expandItem,
      swapExpanded,
      confirmAndRemove,
    } = useCollapsibleItems(focusTarget);

    const handleUpdateItem = <K extends keyof EducationItem>(
      index: number,
      field: K,
      value: EducationItem[K]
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
      const edu = items[index];
      const label =
        [edu?.degree, edu?.institution].filter(Boolean).join(" — ") ||
        `Edukacja #${index + 1}`;
      void confirmAndRemove(index, label, anchorEl, () => {
        onChange({
          ...block,
          items: items.filter((_, i) => i !== index),
        });
      });
    };

    const handleAddItem = () => {
      const newItem: EducationItem = {
        institution: "",
        degree: "",
        field_of_study: "",
        start_date: "",
        end_date: "",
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
            Brak wpisów edukacji. Dodaj pierwszą uczelnię lub szkołę poniżej.
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((edu, idx) => {
              const title = [edu.degree, edu.institution]
                .filter(Boolean)
                .join(" — ");

              return (
                <CVCollapsibleItem
                  key={idx}
                  dataField={`section-item:${block.id}:${idx}`}
                  title={title}
                  fallbackTitle={`Edukacja #${idx + 1}`}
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
                      label="Uczelnia / Szkoła"
                      value={edu.institution}
                      onChange={(e) =>
                        handleUpdateItem(idx, "institution", e.target.value)
                      }
                      required
                    />
                    <Input
                      label="Stopień"
                      value={edu.degree}
                      onChange={(e) =>
                        handleUpdateItem(idx, "degree", e.target.value)
                      }
                    />
                    <div className="sm:col-span-2">
                      <Input
                        label="Kierunek"
                        value={edu.field_of_study}
                        onChange={(e) =>
                          handleUpdateItem(idx, "field_of_study", e.target.value)
                        }
                      />
                    </div>
                    <DateInput
                      label="Początek"
                      value={edu.start_date}
                      onChange={(val) =>
                        handleUpdateItem(idx, "start_date", val)
                      }
                    />
                    <DateInput
                      label="Koniec"
                      value={edu.end_date}
                      onChange={(val) => handleUpdateItem(idx, "end_date", val)}
                    />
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
            Dodaj pustą edukację
          </Button>
          {onImportFromKB && (
            <Button
              size="sm"
              variant="outline"
              onClick={onImportFromKB}
              className="text-xs h-8 text-slate-700 dark:text-neutral-200 border-slate-200 dark:border-transparent dark:bg-neutral-800 dark:hover:bg-neutral-700 hover:bg-stone-100 rounded-xl font-semibold"
            >
              <Database className="h-3.5 w-3.5 mr-1.5 text-brand-600 dark:text-brand-400" />
              Dodaj edukację z bazy wiedzy
            </Button>
          )}
        </div>
      </div>
    );
  }
);

EducationSectionForm.displayName = "EducationSectionForm";
