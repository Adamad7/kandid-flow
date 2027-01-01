import React from "react";
import { Database, Plus } from "lucide-react";
import type { SkillCategoryItem, SkillsSectionBlock } from "../../../types";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import {
  CVCollapsibleItem,
  useCollapsibleItems,
  type SectionFocusTarget,
} from "./CVCollapsibleItem";
import { TagChipInput } from "./TagChipInput";

export interface SkillsSectionFormProps {
  block: SkillsSectionBlock;
  onChange: (updated: SkillsSectionBlock) => void;
  focusTarget?: SectionFocusTarget | null;
  onImportFromKB?: () => void;
}

export const SkillsSectionForm: React.FC<SkillsSectionFormProps> = React.memo(
  ({ block, onChange, focusTarget, onImportFromKB }) => {
    const items = block.items || [];
    const {
      expandedIndices,
      toggleItem,
      expandItem,
      swapExpanded,
      confirmAndRemove,
    } = useCollapsibleItems(focusTarget);

    const handleUpdateCategoryName = (catIndex: number, category: string) => {
      const newItems = [...items];
      if (newItems[catIndex]) {
        newItems[catIndex] = { ...newItems[catIndex], category };
        onChange({ ...block, items: newItems });
      }
    };

    const handleUpdateSkills = (catIndex: number, skills: string[]) => {
      const newItems = [...items];
      if (newItems[catIndex]) {
        newItems[catIndex] = { ...newItems[catIndex], skills };
        onChange({ ...block, items: newItems });
      }
    };

    const handleMoveUp = (catIndex: number) => {
      if (catIndex <= 0) return;
      const newItems = [...items];
      const temp = newItems[catIndex - 1];
      newItems[catIndex - 1] = newItems[catIndex];
      newItems[catIndex] = temp;
      swapExpanded(catIndex, catIndex - 1);
      onChange({ ...block, items: newItems });
    };

    const handleMoveDown = (catIndex: number) => {
      if (catIndex >= items.length - 1) return;
      const newItems = [...items];
      const temp = newItems[catIndex + 1];
      newItems[catIndex + 1] = newItems[catIndex];
      newItems[catIndex] = temp;
      swapExpanded(catIndex, catIndex + 1);
      onChange({ ...block, items: newItems });
    };

    const handleRemoveCategory = (
      catIndex: number,
      anchorEl: HTMLElement | null
    ) => {
      const label = items[catIndex]?.category?.trim() || `Kategoria #${catIndex + 1}`;
      void confirmAndRemove(catIndex, label, anchorEl, () => {
        onChange({
          ...block,
          items: items.filter((_, i) => i !== catIndex),
        });
      });
    };

    const handleAddCategory = () => {
      const newCat: SkillCategoryItem = {
        category: "",
        skills: [],
      };
      const nextIndex = items.length;
      onChange({
        ...block,
        items: [...items, newCat],
      });
      expandItem(nextIndex);
    };

    return (
      <div className="space-y-2.5">
        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-neutral-800 px-4 py-6 text-center text-xs text-slate-400 dark:text-neutral-500">
            Brak kategorii umiejętności. Dodaj pierwszą kategorię poniżej.
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((cat, catIdx) => (
              <CVCollapsibleItem
                key={catIdx}
                dataField={`section-item:${block.id}:${catIdx}`}
                title={cat.category}
                fallbackTitle={`Kategoria #${catIdx + 1}`}
                isExpanded={expandedIndices.has(catIdx)}
                canMoveUp={catIdx > 0}
                canMoveDown={catIdx < items.length - 1}
                onToggle={() => toggleItem(catIdx)}
                onMoveUp={() => handleMoveUp(catIdx)}
                onMoveDown={() => handleMoveDown(catIdx)}
                onRemove={(el) => handleRemoveCategory(catIdx, el)}
              >
                <Input
                  label="Nazwa kategorii"
                  value={cat.category}
                  onChange={(e) =>
                    handleUpdateCategoryName(catIdx, e.target.value)
                  }
                  placeholder="np. Języki i frameworki"
                />

                <TagChipInput
                  label="Umiejętności"
                  value={cat.skills || []}
                  onChange={(newSkills) => handleUpdateSkills(catIdx, newSkills)}
                  placeholder="Wpisz umiejętność i naciśnij Enter lub przecinek..."
                />
              </CVCollapsibleItem>
            ))}
          </div>
        )}

        <div className="pt-1 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={handleAddCategory}
            className="text-xs h-8 text-brand-600 dark:text-brand-400 border-brand-200 dark:border-transparent dark:bg-neutral-800 dark:hover:bg-neutral-700 hover:bg-brand-50 rounded-xl font-semibold"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Dodaj pustą kategorię
          </Button>
          {onImportFromKB && (
            <Button
              size="sm"
              variant="outline"
              onClick={onImportFromKB}
              className="text-xs h-8 text-slate-700 dark:text-neutral-200 border-slate-200 dark:border-transparent dark:bg-neutral-800 dark:hover:bg-neutral-700 hover:bg-stone-100 rounded-xl font-semibold"
            >
              <Database className="h-3.5 w-3.5 mr-1.5 text-brand-600 dark:text-brand-400" />
              Dodaj umiejętności z bazy wiedzy
            </Button>
          )}
        </div>
      </div>
    );
  }
);

SkillsSectionForm.displayName = "SkillsSectionForm";
