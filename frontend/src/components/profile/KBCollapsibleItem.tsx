import React, { useCallback, useState } from "react";
import { ChevronDown, ChevronRight, ChevronUp, Trash2 } from "lucide-react";
import { cn } from "../../lib/utils";
import { toAnchorRect, useConfirm } from "../ui/FeedbackProvider";

export function useKBCollapsibleList(itemCount: number) {
  const confirm = useConfirm();
  const [expandedIndices, setExpandedIndices] = useState<Set<number>>(
    () => new Set()
  );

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
      if (prev.has(index)) return prev;
      const next = new Set(prev);
      next.add(index);
      return next;
    });
  }, []);

  const expandAll = useCallback(() => {
    const all = new Set<number>();
    for (let i = 0; i < itemCount; i += 1) {
      all.add(i);
    }
    setExpandedIndices(all);
  }, [itemCount]);

  const collapseAll = useCallback(() => {
    setExpandedIndices(new Set());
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
        description: `Czy na pewno chcesz usunąć „${itemTitle}” z bazy wiedzy?`,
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

  const allExpanded =
    itemCount > 0 &&
    Array.from({ length: itemCount }, (_, i) => i).every((i) =>
      expandedIndices.has(i)
    );

  return {
    expandedIndices,
    allExpanded,
    toggleItem,
    expandItem,
    expandAll,
    collapseAll,
    swapExpanded,
    confirmAndRemove,
  };
}

export interface KBCollapsibleItemProps {
  title?: string | null;
  fallbackTitle: string;
  subtitle?: string | null;
  badges?: React.ReactNode;
  headerActions?: React.ReactNode;
  isExpanded: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onToggle: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: (anchorEl: HTMLElement | null) => void;
  children: React.ReactNode;
}

export const KBCollapsibleItem: React.FC<KBCollapsibleItemProps> = ({
  title,
  fallbackTitle,
  subtitle,
  badges,
  headerActions,
  isExpanded,
  canMoveUp,
  canMoveDown,
  onToggle,
  onMoveUp,
  onMoveDown,
  onRemove,
  children,
}) => {
  const displayTitle = title?.trim() || fallbackTitle;
  const isFallback = !title?.trim();

  return (
    <div className="rounded-xl border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-900 transition-colors">
      <div className="flex items-start justify-between gap-2 px-3.5 py-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={isExpanded}
          className="flex-1 min-w-0 text-left rounded-lg hover:text-brand-600 dark:hover:text-brand-400 transition-colors cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
        >
          <div className="flex items-center gap-2.5 min-h-7">
            <ChevronRight
              className={cn(
                "h-4 w-4 shrink-0 text-slate-400 dark:text-neutral-500 transition-transform duration-150",
                isExpanded && "rotate-90 text-brand-600 dark:text-brand-400"
              )}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
              <span
                className={cn(
                  "text-sm font-semibold truncate",
                  isFallback
                    ? "text-slate-400 dark:text-neutral-500 italic font-medium"
                    : "text-slate-900 dark:text-neutral-100"
                )}
              >
                {displayTitle}
              </span>
              {badges}
            </div>
          </div>
          {!isExpanded && subtitle && (
            <p className="pl-[26px] text-xs text-slate-500 dark:text-neutral-400 truncate mt-0.5">
              {subtitle}
            </p>
          )}
        </button>

        <div className="flex items-center gap-1 shrink-0 min-h-7">
          {headerActions}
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
        <div className="px-4 pb-4 pt-3 border-t border-slate-100 dark:border-neutral-800/80 space-y-3.5">
          {children}
        </div>
      )}
    </div>
  );
};
