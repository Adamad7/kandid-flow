import React from "react";
import { ArrowUpRight } from "lucide-react";
import type { CustomSectionBlock, SectionGenerationMode } from "../../../types";
import { cn } from "../../../lib/utils";
import { STANDARD_SECTION_DEFAULTS, type KBTabId } from "../kbHelpers";
import { KBSectionModeSwitch } from "../KBSectionModeSwitch";
import { getSectionIconComponent } from "../KBSidebar";

export interface KBDefaultsMatrixSectionProps {
  sectionTitles: Record<string, string>;
  customSections: CustomSectionBlock[];
  getSectionMode: (secId: string) => SectionGenerationMode;
  onSetSectionMode: (secId: string, mode: SectionGenerationMode) => void;
  onJumpToSection: (tabId: KBTabId) => void;
}

export const KBDefaultsMatrixSection: React.FC<KBDefaultsMatrixSectionProps> = ({
  sectionTitles,
  customSections,
  getSectionMode,
  onSetSectionMode,
  onJumpToSection,
}) => {
  const rows = [
    ...STANDARD_SECTION_DEFAULTS.map((std) => ({
      id: std.id,
      label: sectionTitles[std.id]?.trim() || std.title,
      description: std.description,
      icon: getSectionIconComponent(std.id),
    })),
    ...customSections.map((cs) => ({
      id: cs.id,
      label: cs.title.trim() || "Własna sekcja",
      description: "Niestandardowa sekcja bazy wiedzy",
      icon: getSectionIconComponent("custom"),
    })),
  ];

  const aiCount = rows.filter((r) => getSectionMode(r.id) === "ai").length;
  const rawCount = rows.filter((r) => getSectionMode(r.id) === "raw").length;
  const offCount = rows.filter((r) => getSectionMode(r.id) === "off").length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs text-slate-500 dark:text-neutral-400">
        <span>
          Konfiguracja domyślna stosowana przy tworzeniu CV dla nowej oferty pracy.
        </span>
        <div className="flex items-center gap-3 font-medium tabular-nums">
          <span className="text-brand-600 dark:text-brand-400">
            AI: {aiCount}
          </span>
          <span className="text-slate-700 dark:text-neutral-300">
            Z bazy: {rawCount}
          </span>
          <span className="text-slate-400 dark:text-neutral-500">
            Pominięte: {offCount}
          </span>
        </div>
      </div>

      <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-slate-200/80 dark:border-transparent divide-y divide-slate-100 dark:divide-neutral-800/80 overflow-hidden">
        {rows.map((row) => {
          const IconComp = row.icon;
          const mode = getSectionMode(row.id);
          const isOff = mode === "off";

          return (
            <div
              key={row.id}
              className={cn(
                "flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-stone-50/80 dark:hover:bg-neutral-800/40",
                isOff && "opacity-65"
              )}
            >
              <button
                type="button"
                onClick={() => onJumpToSection(row.id)}
                className="group flex items-center gap-3 min-w-0 text-left cursor-pointer outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 rounded-lg"
                title={`Przejdź do edycji sekcji „${row.label}”`}
              >
                <div
                  className={cn(
                    "h-8 w-8 rounded-lg flex items-center justify-center shrink-0 transition-colors",
                    isOff
                      ? "bg-stone-100 text-slate-400 dark:bg-neutral-800 dark:text-neutral-500"
                      : "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400"
                  )}
                >
                  <IconComp className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-slate-900 dark:text-neutral-100 truncate group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
                      {row.label}
                    </span>
                    <ArrowUpRight
                      className="h-3.5 w-3.5 text-slate-300 dark:text-neutral-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-neutral-400 truncate">
                    {row.description}
                  </p>
                </div>
              </button>

              <div className="self-end sm:self-auto shrink-0">
                <KBSectionModeSwitch
                  mode={mode}
                  onChange={(nextMode) => onSetSectionMode(row.id, nextMode)}
                  ariaLabel={`Domyślny tryb dla sekcji ${row.label}`}
                  compact
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
