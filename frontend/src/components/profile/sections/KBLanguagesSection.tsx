import React from "react";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import type { LanguageItem } from "../../../types";
import { SUGGESTED_LANGUAGE_LEVELS } from "../../../lib/constants";
import { cn } from "../../../lib/utils";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { toAnchorRect, useConfirm } from "../../ui/FeedbackProvider";
import { formatPolishCount, moveArrayItem } from "../kbHelpers";

export interface KBLanguagesSectionProps {
  items: LanguageItem[];
  onChange: (items: LanguageItem[]) => void;
}

export const KBLanguagesSection: React.FC<KBLanguagesSectionProps> = ({
  items,
  onChange,
}) => {
  const confirm = useConfirm();

  const handleAdd = () => {
    onChange([...items, { name: "Nowy język", level: "B2" }]);
  };

  const handleUpdate = (
    index: number,
    field: keyof LanguageItem,
    value: string
  ) => {
    const next = [...items];
    next[index] = { ...next[index], [field]: value };
    onChange(next);
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    onChange(moveArrayItem(items, fromIndex, toIndex));
  };

  const handleRemove = async (
    index: number,
    name: string,
    anchorEl: HTMLElement | null
  ) => {
    const label = name.trim() || `Język #${index + 1}`;
    const ok = await confirm({
      title: "Usunąć język?",
      description: `Czy na pewno chcesz usunąć „${label}” z bazy wiedzy?`,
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
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <p className="text-xs text-slate-500 dark:text-neutral-400">
          {formatPolishCount(items.length, "język", "języki", "języków")}
        </p>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={handleAdd}
          className="text-xs h-8"
        >
          <Plus className="h-3.5 w-3.5" />
          Dodaj język
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent p-8 text-center space-y-3">
          <p className="text-sm text-slate-500 dark:text-neutral-400">
            Brak dodanych języków.
          </p>
          <Button type="button" size="sm" variant="primary" onClick={handleAdd}>
            <Plus className="h-3.5 w-3.5" />
            Dodaj język
          </Button>
        </div>
      ) : (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent divide-y divide-slate-100 dark:divide-neutral-800/80">
          {items.map((lang, idx) => {
            const normalizedLevel = lang.level.trim().toLowerCase();

            return (
              <div key={idx} className="p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-0">
                    <Input
                      label="Język"
                      value={lang.name}
                      onChange={(e) =>
                        handleUpdate(idx, "name", e.target.value)
                      }
                      placeholder="np. Angielski, Niemiecki, Polski"
                      required
                    />
                    <Input
                      label="Poziom biegłości"
                      value={lang.level}
                      onChange={(e) =>
                        handleUpdate(idx, "level", e.target.value)
                      }
                      placeholder="np. C1, B2, Biegły, Ojczysty"
                      required
                    />
                  </div>

                  <div className="flex items-center gap-0.5 pt-6 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMove(idx, idx - 1)}
                      disabled={idx === 0}
                      className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                      title="Przesuń w górę"
                      aria-label="Przesuń język w górę"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMove(idx, idx + 1)}
                      disabled={idx === items.length - 1}
                      className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                      title="Przesuń w dół"
                      aria-label="Przesuń język w dół"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) =>
                        void handleRemove(idx, lang.name, e.currentTarget)
                      }
                      className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
                      title="Usuń język"
                      aria-label={`Usuń język ${lang.name || idx + 1}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Clickable Level Presets */}
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label="Sugerowane poziomy biegłości"
                >
                  {SUGGESTED_LANGUAGE_LEVELS.map((preset) => {
                    const isSelected =
                      normalizedLevel === preset.toLowerCase();
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handleUpdate(idx, "level", preset)}
                        className={cn(
                          "px-2 py-0.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
                          isSelected
                            ? "bg-brand-600 text-white border-brand-600 dark:bg-brand-600 dark:text-white dark:border-transparent"
                            : "bg-stone-100 text-slate-600 border-slate-200/80 hover:border-brand-400 hover:text-brand-700 dark:bg-neutral-800 dark:text-neutral-300 dark:border-transparent dark:hover:bg-neutral-700 dark:hover:text-white"
                        )}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
