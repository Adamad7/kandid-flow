import React from "react";
import { Database, Plus } from "lucide-react";
import type { ExperienceItem, ExperienceSectionBlock } from "../../../types";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { Textarea } from "../../ui/Textarea";
import { DateInput } from "../../ui/DateInput";
import {
  CVCollapsibleItem,
  useCollapsibleItems,
  type SectionFocusTarget,
} from "./CVCollapsibleItem";

export interface ExperienceSectionFormProps {
  block: ExperienceSectionBlock;
  onChange: (updated: ExperienceSectionBlock) => void;
  focusTarget?: SectionFocusTarget | null;
  onImportFromKB?: () => void;
}

export const ExperienceSectionForm: React.FC<ExperienceSectionFormProps> = React.memo(
  ({ block, onChange, focusTarget, onImportFromKB }) => {
    const items = block.items || [];
    const {
      expandedIndices,
      toggleItem,
      expandItem,
      swapExpanded,
      confirmAndRemove,
    } = useCollapsibleItems(focusTarget);

    const handleUpdateItem = <K extends keyof ExperienceItem>(
      index: number,
      field: K,
      value: ExperienceItem[K]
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
      const item = items[index];
      const label =
        [item?.position, item?.company].filter(Boolean).join(" — ") ||
        `Stanowisko #${index + 1}`;
      void confirmAndRemove(index, label, anchorEl, () => {
        onChange({
          ...block,
          items: items.filter((_, i) => i !== index),
        });
      });
    };

    const handleAddItem = () => {
      const newItem: ExperienceItem = {
        position: "",
        company: "",
        location: "",
        start_date: "",
        end_date: "",
        highlights: [],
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
            Brak stanowisk. Dodaj pierwsze doświadczenie poniżej.
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((item, idx) => {
              const title = [item.position, item.company]
                .filter(Boolean)
                .join(" — ");

              return (
                <CVCollapsibleItem
                  key={idx}
                  dataField={`section-item:${block.id}:${idx}`}
                  title={title}
                  fallbackTitle={`Stanowisko #${idx + 1}`}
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
                      label="Stanowisko"
                      value={item.position}
                      onChange={(e) =>
                        handleUpdateItem(idx, "position", e.target.value)
                      }
                      required
                    />
                    <Input
                      label="Firma"
                      value={item.company}
                      onChange={(e) =>
                        handleUpdateItem(idx, "company", e.target.value)
                      }
                    />
                    <Input
                      label="Lokalizacja"
                      value={item.location}
                      onChange={(e) =>
                        handleUpdateItem(idx, "location", e.target.value)
                      }
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <DateInput
                        label="Początek"
                        value={item.start_date}
                        onChange={(val) =>
                          handleUpdateItem(idx, "start_date", val)
                        }
                      />
                      <DateInput
                        label="Koniec"
                        value={item.end_date}
                        onChange={(val) =>
                          handleUpdateItem(idx, "end_date", val)
                        }
                      />
                    </div>
                  </div>

                  <Textarea
                    label="Punkty osiągnięć (jeden w wierszu)"
                    value={item.highlights.join("\n")}
                    onChange={(e) =>
                      handleUpdateItem(
                        idx,
                        "highlights",
                        e.target.value
                          .split("\n")
                          .filter((l) => l.trim().length > 0)
                      )
                    }
                    rows={3}
                  />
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
            Dodaj puste stanowisko
          </Button>
          {onImportFromKB && (
            <Button
              size="sm"
              variant="outline"
              onClick={onImportFromKB}
              className="text-xs h-8 text-slate-700 dark:text-neutral-200 border-slate-200 dark:border-transparent dark:bg-neutral-800 dark:hover:bg-neutral-700 hover:bg-stone-100 rounded-xl font-semibold"
            >
              <Database className="h-3.5 w-3.5 mr-1.5 text-brand-600 dark:text-brand-400" />
              Dodaj stanowisko z bazy wiedzy
            </Button>
          )}
        </div>
      </div>
    );
  }
);

ExperienceSectionForm.displayName = "ExperienceSectionForm";
