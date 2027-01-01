import React, { useEffect, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import type { ContactFieldDiff, ContactFieldKey } from "./kbImportUtils";

export interface KBContactImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  diffs: ContactFieldDiff[];
  onApply: (selectedKeys: ContactFieldKey[]) => void;
}

export const KBContactImportModal: React.FC<KBContactImportModalProps> = ({
  isOpen,
  onClose,
  diffs,
  onApply,
}) => {
  const [selectedKeys, setSelectedKeys] = useState<Set<ContactFieldKey>>(
    () => new Set()
  );

  // By default check empty (non-conflicting) fields and leave conflicting fields unchecked
  useEffect(() => {
    if (!isOpen) return;
    const initial = new Set<ContactFieldKey>();
    diffs.forEach((d) => {
      if (!d.isConflict) initial.add(d.key);
    });
    setSelectedKeys(initial);
  }, [isOpen, diffs]);

  const toggleKey = (key: ContactFieldKey) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Uzupełnij dane kontaktowe z bazy wiedzy"
      description="Wybierz pola do wczytania. Obecne „Stanowisko docelowe” w tym CV pozostanie bez zmian."
      maxWidth="lg"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-end gap-1.5 text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setSelectedKeys(new Set(diffs.map((d) => d.key)))}
            className="px-2.5 py-1 rounded-lg bg-stone-100 text-slate-700 hover:bg-stone-200/80 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
          >
            Zaznacz wszystko
          </button>
          <button
            type="button"
            onClick={() => setSelectedKeys(new Set())}
            className="px-2 py-1 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-stone-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            Wyczyść
          </button>
        </div>

        <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-0.5">
          {diffs.map((diff) => {
            const isChecked = selectedKeys.has(diff.key);
            return (
              <label
                key={diff.key}
                className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 cursor-pointer transition-colors ${
                  isChecked
                    ? "border-brand-400 bg-brand-50/50 dark:bg-brand-950/35 dark:border-brand-500/50"
                    : "border-slate-200/80 bg-stone-50/70 hover:bg-stone-100/70 dark:border-transparent dark:bg-neutral-800/75 dark:hover:bg-neutral-800"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleKey(diff.key)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-neutral-600 accent-brand-600 cursor-pointer shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-neutral-100">
                      {diff.label}
                    </span>
                    {diff.isConflict ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100/90 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        Nadpisze obecną wartość
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100/80 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                        Puste w CV
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {diff.currentValue ? (
                      <>
                        <span className="text-slate-500 dark:text-neutral-400 line-through truncate max-w-[180px]">
                          {diff.currentValue}
                        </span>
                        <ArrowRight className="h-3 w-3 text-slate-400 shrink-0" />
                      </>
                    ) : null}
                    <span className="font-semibold text-slate-800 dark:text-neutral-100 break-all">
                      {diff.kbValue}
                    </span>
                  </div>
                </div>
              </label>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-neutral-800">
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            className="rounded-xl text-xs h-8"
          >
            Anuluj
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={selectedKeys.size === 0}
            onClick={() => onApply(Array.from(selectedKeys))}
            className="rounded-xl text-xs h-8 font-semibold"
          >
            <Check className="h-3.5 w-3.5 mr-1.5" />
            Zastosuj ({selectedKeys.size})
          </Button>
        </div>
      </div>
    </Modal>
  );
};
