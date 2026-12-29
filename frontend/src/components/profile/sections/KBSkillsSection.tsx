import React from "react";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import type { SkillCategoryItem } from "../../../types";
import { Button } from "../../ui/Button";
import { toAnchorRect, useConfirm } from "../../ui/FeedbackProvider";
import { TagChipInput } from "../../cv-editor/sections/TagChipInput";
import { formatPolishCount, moveArrayItem } from "../kbHelpers";

export interface KBSkillsSectionProps {
  items: SkillCategoryItem[];
  onChange: (items: SkillCategoryItem[]) => void;
}

export const KBSkillsSection: React.FC<KBSkillsSectionProps> = ({
  items,
  onChange,
}) => {
  const confirm = useConfirm();

  const totalSkills = items.reduce(
    (sum, cat) => sum + (cat.skills?.length || 0),
    0
  );

  const handleAddCategory = () => {
    onChange([...items, { category: "Nowa kategoria", skills: [] }]);
  };

  const handleUpdateCategoryName = (index: number, name: string) => {
    const next = [...items];
    next[index] = { ...next[index], category: name };
    onChange(next);
  };

  const handleUpdateSkills = (index: number, skills: string[]) => {
    const next = [...items];
    next[index] = { ...next[index], skills };
    onChange(next);
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    onChange(moveArrayItem(items, fromIndex, toIndex));
  };

  const handleRemove = async (
    index: number,
    categoryName: string,
    anchorEl: HTMLElement | null
  ) => {
    const label = categoryName.trim() || `Kategoria #${index + 1}`;
    const skillCount = items[index]?.skills?.length || 0;
    const ok = await confirm({
      title: "Usunąć kategorię umiejętności?",
      description:
        skillCount > 0
          ? `Czy na pewno chcesz usunąć kategorię „${label}” wraz z ${formatPolishCount(skillCount, "umiejętnością", "umiejętnościami", "umiejętnościami")}?`
          : `Czy na pewno chcesz usunąć kategorię „${label}”?`,
      confirmLabel: "Usuń",
      cancelLabel: "Anuluj",
      variant: "destructive",
      anchorRect: toAnchorRect(anchorEl),
    });
    if (!ok) return;
    onChange(items.filter((_, idx) => idx !== index));
  };

  return (
    <div className="space-y-3">
      {/* Compact Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <p className="text-xs text-slate-500 dark:text-neutral-400">
          {formatPolishCount(items.length, "kategoria", "kategorie", "kategorii")}
          {" · "}
          {formatPolishCount(
            totalSkills,
            "umiejętność",
            "umiejętności",
            "umiejętności"
          )}
          <span className="hidden sm:inline">
            {" "}
            — wpisz nazwę i naciśnij Enter lub przecinek, aby dodać tag
          </span>
        </p>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={handleAddCategory}
          className="text-xs h-8"
        >
          <Plus className="h-3.5 w-3.5" />
          Dodaj kategorię
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-8 text-center space-y-3">
          <p className="text-sm text-slate-500 dark:text-neutral-400">
            Brak zdefiniowanych kategorii umiejętności.
          </p>
          <Button
            type="button"
            size="sm"
            variant="primary"
            onClick={handleAddCategory}
          >
            <Plus className="h-3.5 w-3.5" />
            Dodaj pierwszą kategorię
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((cat, idx) => (
            <div
              key={idx}
              className="bg-white dark:bg-neutral-900 rounded-xl border border-slate-200/80 dark:border-transparent p-3.5 sm:p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <input
                    type="text"
                    value={cat.category}
                    onChange={(e) =>
                      handleUpdateCategoryName(idx, e.target.value)
                    }
                    placeholder="Nazwa kategorii (np. Backend, Chmura, Narzędzia...)"
                    aria-label="Nazwa kategorii umiejętności"
                    className="flex-1 min-w-0 font-semibold text-sm text-slate-900 dark:text-neutral-100 bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-neutral-700 focus:border-brand-500 dark:focus:border-brand-400 outline-none focus:outline-none py-0.5 transition-colors placeholder:text-slate-400 dark:placeholder:text-neutral-500 placeholder:font-normal"
                  />
                  <span className="text-[11px] font-semibold tabular-nums px-1.5 py-0.5 rounded-md bg-stone-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400 shrink-0">
                    {cat.skills?.length || 0}
                  </span>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMove(idx, idx - 1)}
                    disabled={idx === 0}
                    className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                    title="Przesuń w górę"
                    aria-label="Przesuń kategorię w górę"
                  >
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMove(idx, idx + 1)}
                    disabled={idx === items.length - 1}
                    className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                    title="Przesuń w dół"
                    aria-label="Przesuń kategorię w dół"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) =>
                      void handleRemove(idx, cat.category, e.currentTarget)
                    }
                    className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
                    title="Usuń kategorię"
                    aria-label={`Usuń kategorię ${cat.category || idx + 1}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <TagChipInput
                value={cat.skills || []}
                onChange={(nextSkills) => handleUpdateSkills(idx, nextSkills)}
                placeholder="Wpisz umiejętność i naciśnij Enter lub wklej listę po przecinku..."
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
