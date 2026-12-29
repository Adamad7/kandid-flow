import React from "react";
import { Sparkles } from "lucide-react";
import type { SectionGenerationMode } from "../../types";
import { cn } from "../../lib/utils";

export interface KBSectionModeSwitchProps {
  mode: SectionGenerationMode;
  onChange: (mode: SectionGenerationMode) => void;
  ariaLabel?: string;
  compact?: boolean;
}

export const KBSectionModeSwitch: React.FC<KBSectionModeSwitchProps> = ({
  mode,
  onChange,
  ariaLabel = "Domyślny tryb generowania sekcji w CV",
  compact = false,
}) => {
  const isOff = mode === "off";
  const isRaw = mode === "raw";
  const isAi = mode === "ai";

  const buttonPadding = compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1 text-xs";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex shrink-0 rounded-xl border border-slate-200/90 dark:border-transparent p-0.5 bg-stone-100 dark:bg-neutral-950 font-semibold"
    >
      <button
        type="button"
        aria-pressed={isOff}
        onClick={() => onChange("off")}
        className={cn(
          buttonPadding,
          "rounded-lg transition-colors duration-150 select-none whitespace-nowrap cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
          isOff
            ? "bg-white text-slate-900 shadow-xs dark:bg-neutral-800 dark:text-neutral-100 dark:shadow-none"
            : "bg-transparent text-slate-500 hover:text-slate-800 dark:bg-transparent dark:text-neutral-400 dark:hover:text-neutral-200"
        )}
      >
        Nie umieszczaj
      </button>
      <button
        type="button"
        aria-pressed={isRaw}
        onClick={() => onChange("raw")}
        className={cn(
          buttonPadding,
          "rounded-lg transition-colors duration-150 select-none whitespace-nowrap cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
          isRaw
            ? "bg-slate-900 text-white dark:bg-neutral-700 dark:text-white"
            : "bg-transparent text-slate-500 hover:text-slate-800 dark:bg-transparent dark:text-neutral-400 dark:hover:text-neutral-200"
        )}
      >
        Z bazy wiedzy
      </button>
      <button
        type="button"
        aria-pressed={isAi}
        onClick={() => onChange("ai")}
        className={cn(
          buttonPadding,
          "rounded-lg transition-colors duration-150 flex items-center gap-1 select-none whitespace-nowrap cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40",
          isAi
            ? "bg-brand-600 text-white dark:bg-brand-600 dark:text-white"
            : "bg-transparent text-slate-500 hover:text-slate-800 dark:bg-transparent dark:text-neutral-400 dark:hover:text-neutral-200"
        )}
      >
        <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
        Generuj AI
      </button>
    </div>
  );
};
