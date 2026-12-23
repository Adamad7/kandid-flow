import React from "react";
import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { FileStack, Merge, Plus } from "lucide-react";
import { cn } from "../../lib/utils";
import { NEW_PAGE_DROP_ID, type CVPageGroup } from "./pageLayoutUtils";

interface CVPageContainerProps {
  page: CVPageGroup;
  totalPages: number;
  isDraggingAny: boolean;
  onMergeWithPrevious?: (pageIndex: number) => void;
  pageIndex: number;
  children: React.ReactNode;
}

export const CVPageContainer: React.FC<CVPageContainerProps> = ({
  page,
  totalPages,
  isDraggingAny,
  onMergeWithPrevious,
  pageIndex,
  children,
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: page.id });
  const sectionIds = page.sections.map((s) => s.id);
  const count = page.sections.length;

  return (
    <section
      ref={setNodeRef}
      aria-label={`Strona ${page.pageNumber}`}
      className={cn(
        "space-y-2.5 rounded-2xl transition-colors",
        isDraggingAny && "p-2 -mx-2",
        isOver
          ? "bg-brand-50/50 dark:bg-brand-950/20 ring-2 ring-brand-500/40"
          : isDraggingAny
            ? "bg-transparent ring-1 ring-dashed ring-slate-300/70 dark:ring-neutral-800"
            : ""
      )}
    >
      {/* Page Header Strip (canvas-level, not a nested panel) */}
      <div className="flex items-center justify-between gap-2 px-1 pt-1">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-300">
            <FileStack className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
            <span>Strona {page.pageNumber}</span>
          </span>
          <span className="text-[11px] font-medium text-slate-400 dark:text-neutral-500">
            {count === 0
              ? "pusta"
              : count === 1
                ? "1 sekcja"
                : count >= 2 && count <= 4
                  ? `${count} sekcje`
                  : `${count} sekcji`}
          </span>
        </div>

        {pageIndex > 0 && totalPages > 1 && onMergeWithPrevious && (
          <button
            type="button"
            onClick={() => onMergeWithPrevious(pageIndex)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-500 hover:text-slate-800 hover:bg-stone-200/60 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            title="Usuń podział strony i połącz sekcje z poprzednią stroną"
          >
            <Merge className="h-3 w-3" />
            <span>Połącz ze stroną {page.pageNumber - 1}</span>
          </button>
        )}
      </div>

      {/* Sortable Section Cards */}
      <SortableContext
        items={sectionIds}
        strategy={verticalListSortingStrategy}
      >
        <div className="space-y-2.5 min-h-[48px]">
          {count > 0 ? (
            children
          ) : (
            <div
              className={cn(
                "rounded-2xl border-2 border-dashed px-4 py-6 text-center text-xs transition-colors",
                isOver
                  ? "border-brand-500 bg-brand-50/40 text-brand-700 dark:bg-brand-950/30 dark:text-brand-300"
                  : "border-slate-200 dark:border-neutral-800 text-slate-400 dark:text-neutral-500"
              )}
            >
              Przeciągnij tutaj sekcję, aby umieścić ją na Stronie {page.pageNumber}
            </div>
          )}
        </div>
      </SortableContext>
    </section>
  );
};

interface NewPageDropZoneProps {
  nextPageNumber: number;
  isDraggingAny: boolean;
  onAddEmptyPage: () => void;
}

export const NewPageDropZone: React.FC<NewPageDropZoneProps> = ({
  nextPageNumber,
  isDraggingAny,
  onAddEmptyPage,
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: NEW_PAGE_DROP_ID });

  return (
    <div ref={setNodeRef} className="pt-1">
      <button
        type="button"
        onClick={onAddEmptyPage}
        className={cn(
          "w-full rounded-2xl border-2 border-dashed px-4 py-3 text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
          isOver
            ? "border-brand-500 bg-brand-50/70 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300 scale-[1.01]"
            : isDraggingAny
              ? "border-brand-400/70 dark:border-brand-500/50 bg-brand-50/20 dark:bg-brand-950/15 text-brand-600 dark:text-brand-400"
              : "border-slate-200/90 dark:border-neutral-800 bg-transparent hover:border-brand-400 dark:hover:border-brand-500/60 text-slate-500 hover:text-brand-600 dark:text-neutral-400 dark:hover:text-brand-400 hover:bg-brand-50/30 dark:hover:bg-brand-950/15"
        )}
      >
        <Plus className="h-3.5 w-3.5 shrink-0" />
        <span>
          {isOver
            ? `Upuść sekcję, aby utworzyć Stronę ${nextPageNumber}`
            : isDraggingAny
              ? `Upuść tutaj, aby przenieść na nową Stronę ${nextPageNumber}`
              : `Dodaj Stronę ${nextPageNumber} (lub przeciągnij sekcję tutaj)`}
        </span>
      </button>
    </div>
  );
};
