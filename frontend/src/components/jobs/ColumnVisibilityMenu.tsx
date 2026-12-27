import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Columns3, Lock, RotateCcw } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/Button";

export type JobListColumnKey =
  | "created_at"
  | "role_title"
  | "match_score"
  | "rating"
  | "company"
  | "location"
  | "work_model"
  | "salary"
  | "status";

export interface JobListColumnConfig {
  key: JobListColumnKey;
  label: string;
  locked?: boolean;
  gridTrack: string;
  minWidthPx: number;
}

export const JOB_LIST_COLUMNS: readonly JobListColumnConfig[] = [
  {
    key: "created_at",
    label: "Dodano",
    gridTrack: "minmax(65px,0.45fr)",
    minWidthPx: 65,
  },
  {
    key: "role_title",
    label: "Stanowisko",
    locked: true,
    gridTrack: "minmax(160px,2fr)",
    minWidthPx: 160,
  },
  {
    key: "match_score",
    label: "Dopasowanie",
    gridTrack: "minmax(95px,0.85fr)",
    minWidthPx: 95,
  },
  {
    key: "rating",
    label: "Ranga",
    gridTrack: "minmax(95px,0.95fr)",
    minWidthPx: 95,
  },
  {
    key: "company",
    label: "Firma",
    gridTrack: "minmax(95px,1fr)",
    minWidthPx: 95,
  },
  {
    key: "location",
    label: "Lokalizacja",
    gridTrack: "minmax(100px,1.1fr)",
    minWidthPx: 100,
  },
  {
    key: "work_model",
    label: "Tryb pracy",
    gridTrack: "minmax(85px,0.9fr)",
    minWidthPx: 85,
  },
  {
    key: "salary",
    label: "Zarobki",
    gridTrack: "minmax(100px,1.1fr)",
    minWidthPx: 100,
  },
  {
    key: "status",
    label: "Status",
    gridTrack: "minmax(125px,1.25fr)",
    minWidthPx: 125,
  },
] as const;

export type ColumnVisibilityState = Record<JobListColumnKey, boolean>;

export const DEFAULT_COLUMN_VISIBILITY: ColumnVisibilityState = {
  created_at: true,
  role_title: true,
  match_score: true,
  rating: true,
  company: true,
  location: true,
  work_model: true,
  salary: true,
  status: true,
};

const COLUMN_VISIBILITY_STORAGE_KEY = "kandid_job_list_columns";

export function loadColumnVisibility(): ColumnVisibilityState {
  if (typeof window === "undefined") {
    return { ...DEFAULT_COLUMN_VISIBILITY };
  }
  try {
    const raw = window.localStorage.getItem(COLUMN_VISIBILITY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COLUMN_VISIBILITY };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_COLUMN_VISIBILITY };
    }
    const next: ColumnVisibilityState = { ...DEFAULT_COLUMN_VISIBILITY };
    const record = parsed as Partial<Record<JobListColumnKey, unknown>>;
    for (const col of JOB_LIST_COLUMNS) {
      if (col.locked) {
        next[col.key] = true;
      } else if (typeof record[col.key] === "boolean") {
        next[col.key] = record[col.key] as boolean;
      }
    }
    return next;
  } catch {
    return { ...DEFAULT_COLUMN_VISIBILITY };
  }
}

export function saveColumnVisibility(state: ColumnVisibilityState): void {
  if (typeof window === "undefined") return;
  try {
    const sanitized: ColumnVisibilityState = {
      ...state,
      role_title: true,
    };
    window.localStorage.setItem(
      COLUMN_VISIBILITY_STORAGE_KEY,
      JSON.stringify(sanitized)
    );
  } catch {
    // ignore storage errors
  }
}

interface MenuCoords {
  top: number;
  left: number;
  width: number;
  placement: "down" | "up";
}

function computeMenuCoords(
  anchor: HTMLElement,
  menuWidth: number,
  estimatedHeight: number
): MenuCoords {
  const rect = anchor.getBoundingClientRect();
  const gap = 6;
  const margin = 12;

  const spaceBelow = window.innerHeight - rect.bottom;
  const placement: "down" | "up" =
    spaceBelow >= estimatedHeight + gap || spaceBelow >= rect.top
      ? "down"
      : "up";

  const top =
    placement === "down"
      ? rect.bottom + gap
      : Math.max(margin, rect.top - estimatedHeight - gap);

  const left = Math.min(
    Math.max(margin, rect.left),
    window.innerWidth - menuWidth - margin
  );

  return { top, left, width: menuWidth, placement };
}

interface ColumnVisibilityMenuProps {
  visibleColumns: ColumnVisibilityState;
  onToggleColumn: (key: JobListColumnKey) => void;
  onResetColumns: () => void;
}

export const ColumnVisibilityMenu: React.FC<ColumnVisibilityMenuProps> = ({
  visibleColumns,
  onToggleColumn,
  onResetColumns,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const totalCount = JOB_LIST_COLUMNS.length;
  const visibleCount = JOB_LIST_COLUMNS.filter(
    (col) => col.locked || visibleColumns[col.key]
  ).length;
  const hasHiddenColumns = visibleCount < totalCount;

  useEffect(() => {
    if (!isOpen) {
      setCoords(null);
      return;
    }

    const updatePosition = () => {
      if (!triggerRef.current) return;
      const estimatedHeight = JOB_LIST_COLUMNS.length * 36 + 56;
      setCoords(computeMenuCoords(triggerRef.current, 276, estimatedHeight));
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [isOpen]);

  return (
    <>
      <Button
        ref={triggerRef}
        size="sm"
        variant={isOpen ? "primary" : "outline"}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label="Widoczność kolumn"
        title="Wybierz widoczne kolumny tabeli"
        className="text-xs shrink-0 rounded-xl"
      >
        <Columns3 className="h-3.5 w-3.5 mr-1.5" />
        Kolumny
        {hasHiddenColumns && (
          <span
            className={cn(
              "ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none",
              isOpen
                ? "bg-white/20 text-white"
                : "bg-brand-100 text-brand-700 dark:bg-brand-950 dark:text-brand-300"
            )}
          >
            {visibleCount}/{totalCount}
          </span>
        )}
      </Button>

      {isOpen &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Widoczność kolumn listy ofert"
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
            }}
            className={cn(
              "z-[100] rounded-2xl p-2 shadow-2xl",
              "border border-slate-200/90 bg-white text-slate-900",
              "dark:border-transparent dark:bg-neutral-800 dark:text-neutral-100",
              coords.placement === "down"
                ? "kf-dialog-pop-down-in"
                : "kf-dialog-pop-up-in"
            )}
          >
            <div className="flex items-center justify-between gap-2 px-2 pb-2 mb-1 border-b border-slate-100 dark:border-neutral-700/70">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400 whitespace-nowrap">
                Widoczne kolumny
              </span>
              {hasHiddenColumns && (
                <button
                  type="button"
                  onClick={onResetColumns}
                  className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[11px] font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300 outline-none focus:outline-none focus:underline transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3 shrink-0" />
                  Pokaż wszystkie
                </button>
              )}
            </div>

            <div className="space-y-0.5">
              {JOB_LIST_COLUMNS.map((col) => {
                const isLocked = Boolean(col.locked);
                const isChecked = isLocked || visibleColumns[col.key];

                return (
                  <button
                    key={col.key}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={isChecked}
                    disabled={isLocked}
                    title={
                      isLocked
                        ? "Kolumna Stanowisko jest zawsze widoczna"
                        : isChecked
                        ? `Ukryj kolumnę ${col.label}`
                        : `Pokaż kolumnę ${col.label}`
                    }
                    onClick={() => {
                      if (!isLocked) {
                        onToggleColumn(col.key);
                      }
                    }}
                    className={cn(
                      "w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-left outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 transition-colors",
                      isLocked
                        ? "text-slate-500 bg-slate-50/70 dark:text-neutral-400 dark:bg-neutral-900/50 cursor-not-allowed"
                        : isChecked
                        ? "text-slate-800 hover:bg-slate-100 dark:text-neutral-100 dark:hover:bg-neutral-700/70 cursor-pointer"
                        : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-neutral-400 dark:hover:bg-neutral-700/70 dark:hover:text-neutral-100 cursor-pointer"
                    )}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <span
                        className={cn(
                          "flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition-colors",
                          isLocked
                            ? "border-slate-300 bg-slate-200 text-slate-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-400"
                            : isChecked
                            ? "border-brand-600 bg-brand-600 text-white dark:border-brand-500 dark:bg-brand-500 dark:text-neutral-950"
                            : "border-slate-300 bg-white dark:border-neutral-600 dark:bg-neutral-900"
                        )}
                      >
                        {isChecked && <Check className="h-3 w-3 stroke-[2.75]" />}
                      </span>
                      <span className="truncate">{col.label}</span>
                    </span>

                    {isLocked && (
                      <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-medium text-slate-400 dark:text-neutral-500">
                        <Lock className="h-3 w-3" />
                        Wymagana
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
