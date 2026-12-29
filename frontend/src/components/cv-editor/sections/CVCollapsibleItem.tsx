import React, { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, ChevronUp, Trash2 } from "lucide-react";
import { cn } from "../../../lib/utils";
import { toAnchorRect, useConfirm } from "../../ui/FeedbackProvider";

export interface SectionFocusTarget {
  itemIndex: number | null;
  token: number;
}

export function useCollapsibleItems(focusTarget?: SectionFocusTarget | null) {
  const confirm = useConfirm();
  const [expandedIndices, setExpandedIndices] = useState<Set<number>>(
    () => new Set()
  );

  useEffect(() => {
    if (
      focusTarget &&
      focusTarget.itemIndex !== null &&
      focusTarget.itemIndex >= 0
    ) {
      const idx = focusTarget.itemIndex;
      setExpandedIndices((prev) => {
        if (prev.has(idx)) return prev;
        const next = new Set(prev);
        next.add(idx);
        return next;
      });
    }
  }, [focusTarget]);

  const toggleItem = useCallback((index: number) => {
    setExpandedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  }, []);

  const expandItem = useCallback((index: number) => {
    setExpandedIndices((prev) => {
      const next = new Set(prev);
      next.add(index);
      return next;
    });
  }, []);

  const swapExpanded = useCallback((idxA: number, idxB: number) => {
    setExpandedIndices((prev) => {
      const hasA = prev.has(idxA);
      const hasB = prev.has(idxB);
      if (hasA === hasB) return prev;
      const next = new Set(prev);
      if (hasA) {
        next.delete(idxA);
        next.add(idxB);
      } else {
        next.add(idxA);
        next.delete(idxB);
      }
      return next;
    });
  }, []);

  const removeExpandedIndex = useCallback((removedIdx: number) => {
    setExpandedIndices((prev) => {
      const next = new Set<number>();
      prev.forEach((idx) => {
        if (idx < removedIdx) {
          next.add(idx);
        } else if (idx > removedIdx) {
          next.add(idx - 1);
        }
      });
      return next;
    });
  }, []);

  const confirmAndRemove = useCallback(
    async (
      index: number,
      itemTitle: string,
      anchorEl: HTMLElement | null,
      onRemoveConfirmed: () => void
    ) => {
      const ok = await confirm({
        title: "Usunąć wpis?",
        description: `Czy na pewno chcesz usunąć „${itemTitle}” z tej sekcji?`,
        confirmLabel: "Usuń",
        cancelLabel: "Anuluj",
        variant: "destructive",
        anchorRect: toAnchorRect(anchorEl),
      });
      if (!ok) return;
      removeExpandedIndex(index);
      onRemoveConfirmed();
    },
    [confirm, removeExpandedIndex]
  );

  return {
    expandedIndices,
    toggleItem,
    expandItem,
    swapExpanded,
    confirmAndRemove,
  };
}

export interface CVCollapsibleItemProps {
  title?: string | null;
  fallbackTitle: string;
  isExpanded: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onToggle: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: (anchorEl: HTMLElement | null) => void;
  dataField?: string;
  children: React.ReactNode;
}

export const CVCollapsibleItem: React.FC<CVCollapsibleItemProps> = ({
  title,
  fallbackTitle,
  isExpanded,
  canMoveUp,
  canMoveDown,
  onToggle,
  onMoveUp,
  onMoveDown,
  onRemove,
  dataField,
  children,
}) => {
  const displayTitle = title?.trim() || fallbackTitle;
  const isFallback = !title?.trim();

  return (
    <div
      data-cv-field={dataField}
      className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 shadow-none transition-colors"
    >
      <div className="flex items-center justify-between gap-1.5 px-3 py-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isExpanded}
          className="flex-1 min-w-0 flex items-center gap-2 py-0.5 text-left rounded-lg hover:text-brand-600 dark:hover:text-brand-400 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          <ChevronRight
            className={cn(
              "h-4 w-4 shrink-0 text-slate-400 dark:text-neutral-500 transition-transform duration-150",
              isExpanded && "rotate-90 text-brand-600 dark:text-brand-400"
            )}
          />
          <span
            className={cn(
              "text-sm font-semibold truncate",
              isFallback
                ? "text-slate-400 dark:text-neutral-500 italic font-medium"
                : "text-slate-800 dark:text-neutral-100"
            )}
          >
            {displayTitle}
          </span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onMoveUp}
            disabled={!canMoveUp}
            className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            title="Przesuń w górę"
            aria-label="Przesuń wpis w górę"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onMoveDown}
            disabled={!canMoveDown}
            className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-25 cursor-pointer disabled:cursor-not-allowed transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            title="Przesuń w dół"
            aria-label="Przesuń wpis w dół"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => onRemove(e.currentTarget)}
            className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-400 dark:text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40"
            title="Usuń wpis"
            aria-label={`Usuń wpis ${displayTitle}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="border-t border-slate-100 dark:border-neutral-800/80 px-3.5 py-3.5 space-y-3 text-xs">
          {children}
        </div>
      )}
    </div>
  );
};
