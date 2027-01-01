import React from "react";
import { Database, Plus } from "lucide-react";
import type { TrainingItem, TrainingsSectionBlock } from "../../../types";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { Textarea } from "../../ui/Textarea";
import { DateInput } from "../../ui/DateInput";
import {
  CVCollapsibleItem,
  useCollapsibleItems,
  type SectionFocusTarget,
} from "./CVCollapsibleItem";

export interface TrainingsSectionFormProps {
  block: TrainingsSectionBlock;
  onChange: (updated: TrainingsSectionBlock) => void;
  focusTarget?: SectionFocusTarget | null;
  onImportFromKB?: () => void;
}

export const TrainingsSectionForm: React.FC<TrainingsSectionFormProps> = React.memo(
  ({ block, onChange, focusTarget, onImportFromKB }) => {
    const items = block.items || [];
    const {
      expandedIndices,
      toggleItem,
      expandItem,
      swapExpanded,
      confirmAndRemove,
    } = useCollapsibleItems(focusTarget);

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
      const label = items[index]?.name?.trim() || `Szkolenie #${index + 1}`;
      void confirmAndRemove(index, label, anchorEl, () => {
        onChange({
          ...block,
          items: items.filter((_, i) => i !== index),
        });
      });
    };

    const handleAddItem = () => {
      const newItem: TrainingItem = {
        name: "",
        organizer: "",
        date: "",
        description: "",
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
            Brak szkoleń. Dodaj pierwsze szkolenie poniżej.
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((trn, idx) => (
              <CVCollapsibleItem
                key={idx}
                dataField={`section-item:${block.id}:${idx}`}
                title={trn.name}
                fallbackTitle={`Szkolenie #${idx + 1}`}
                isExpanded={expandedIndices.has(idx)}
                canMoveUp={idx > 0}
                canMoveDown={idx < items.length - 1}
                onToggle={() => toggleItem(idx)}
                onMoveUp={() => handleMoveUp(idx)}
                onMoveDown={() => handleMoveDown(idx)}
                onRemove={(el) => handleRemoveItem(idx, el)}
              >
                <Input
                  label="Nazwa szkolenia"
                  value={trn.name}
                  onChange={(e) => handleUpdateItem(idx, "name", e.target.value)}
                  required
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <Input
                      label="Organizator"
                      value={trn.organizer}
                      onChange={(e) =>
                        handleUpdateItem(idx, "organizer", e.target.value)
                      }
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
                  onChange={(e) =>
                    handleUpdateItem(idx, "description", e.target.value)
                  }
                  rows={2}
                />
              </CVCollapsibleItem>
            ))}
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
            Dodaj puste szkolenie
          </Button>
          {onImportFromKB && (
            <Button
              size="sm"
              variant="outline"
              onClick={onImportFromKB}
              className="text-xs h-8 text-slate-700 dark:text-neutral-200 border-slate-200 dark:border-transparent dark:bg-neutral-800 dark:hover:bg-neutral-700 hover:bg-stone-100 rounded-xl font-semibold"
            >
              <Database className="h-3.5 w-3.5 mr-1.5 text-brand-600 dark:text-brand-400" />
              Dodaj szkolenie z bazy wiedzy
            </Button>
          )}
        </div>
      </div>
    );
  }
);

TrainingsSectionForm.displayName = "TrainingsSectionForm";
