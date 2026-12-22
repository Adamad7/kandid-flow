import React from "react";
import { List, LayoutDashboard } from "lucide-react";
import { cn } from "../../lib/utils";

export type JobsViewMode = "list" | "kanban";

interface JobsViewToggleProps {
  mode: JobsViewMode;
  onChange: (mode: JobsViewMode) => void;
}

export const JobsViewToggle: React.FC<JobsViewToggleProps> = ({
  mode,
  onChange,
}) => {
  return (
    <div
      role="group"
      aria-label="Tryb wyświetlania ofert"
      className="inline-flex h-9.5 items-center gap-0.5 rounded-xl border border-slate-200 dark:border-transparent bg-slate-100/80 dark:bg-neutral-950 p-1 shrink-0"
    >
      <button
        type="button"
        onClick={() => onChange("list")}
        aria-pressed={mode === "list"}
        title="Widok listy"
        className={cn(
          "inline-flex h-full items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap",
          mode === "list"
            ? "bg-brand-600 text-white dark:bg-brand-600 dark:text-white"
            : "bg-transparent text-slate-600 hover:text-slate-900 dark:bg-neutral-950 dark:text-neutral-400 dark:hover:text-white"
        )}
      >
        <List className="h-3.5 w-3.5" />
        <span>Lista</span>
      </button>
      <button
        type="button"
        onClick={() => onChange("kanban")}
        aria-pressed={mode === "kanban"}
        title="Widok tablicy Kanban"
        className={cn(
          "inline-flex h-full items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap",
          mode === "kanban"
            ? "bg-brand-600 text-white dark:bg-brand-600 dark:text-white"
            : "bg-transparent text-slate-600 hover:text-slate-900 dark:bg-neutral-950 dark:text-neutral-400 dark:hover:text-white"
        )}
      >
        <LayoutDashboard className="h-3.5 w-3.5" />
        <span>Kanban</span>
      </button>
    </div>
  );
};
