import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  RotateCcw,
} from "lucide-react";
import { cn } from "../../lib/utils";

export interface DateTimePickerProps {
  /** Value in local ISO format "YYYY-MM-DDTHH:mm" */
  value: string;
  onChange: (value: string) => void;
  id?: string;
  className?: string;
  disabled?: boolean;
}

const WEEKDAYS_PL = ["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"] as const;

const MONTHS_PL = [
  "Styczeń",
  "Luty",
  "Marzec",
  "Kwiecień",
  "Maj",
  "Czerwiec",
  "Lipiec",
  "Sierpień",
  "Wrzesień",
  "Październik",
  "Listopad",
  "Grudzień",
] as const;

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTE_STEPS = Array.from({ length: 12 }, (_, i) => i * 5);

const pad = (n: number): string => String(n).padStart(2, "0");

function formatLocalDateTime(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseLocalDateTime(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (match) {
    const [, y, m, d, hh, mm] = match;
    const parsed = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      0,
      0
    );
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  const fallback = new Date(value);
  if (!Number.isNaN(fallback.getTime())) {
    return fallback;
  }
  return new Date();
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

interface PopoverCoords {
  top: number;
  left: number;
  placement: "down" | "up";
}

function computePopoverCoords(
  anchor: HTMLElement,
  popoverWidth: number,
  popoverHeight: number,
  align: "left" | "right" = "left"
): PopoverCoords {
  const rect = anchor.getBoundingClientRect();
  const gap = 6;
  const margin = 12;

  const spaceBelow = window.innerHeight - rect.bottom;
  const placement: "down" | "up" =
    spaceBelow >= popoverHeight + gap || spaceBelow >= rect.top ? "down" : "up";

  const rawTop =
    placement === "down"
      ? rect.bottom + gap
      : Math.max(margin, rect.top - popoverHeight - gap);

  const rawLeft = align === "right" ? rect.right - popoverWidth : rect.left;
  const clampedLeft = Math.min(
    Math.max(margin, rawLeft),
    window.innerWidth - popoverWidth - margin
  );

  return { top: rawTop, left: clampedLeft, placement };
}

export const DateTimePicker: React.FC<DateTimePickerProps> = ({
  value,
  onChange,
  id,
  className,
  disabled = false,
}) => {
  const generatedId = useId();
  const baseId = id ?? generatedId;

  const selectedDate = useMemo(() => parseLocalDateTime(value), [value]);

  const [openPopover, setOpenPopover] = useState<"calendar" | "time" | null>(
    null
  );
  const [viewYear, setViewYear] = useState<number>(selectedDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(selectedDate.getMonth());
  const [popoverCoords, setPopoverCoords] = useState<PopoverCoords | null>(
    null
  );

  // Draft values for direct keyboard typing in HH : MM inputs
  const [hourDraft, setHourDraft] = useState<string>(
    pad(selectedDate.getHours())
  );
  const [minuteDraft, setMinuteDraft] = useState<string>(
    pad(selectedDate.getMinutes())
  );

  const dateTriggerRef = useRef<HTMLButtonElement>(null);
  const timeContainerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const activeHourBtnRef = useRef<HTMLButtonElement>(null);
  const activeMinuteBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setHourDraft(pad(selectedDate.getHours()));
    setMinuteDraft(pad(selectedDate.getMinutes()));
  }, [selectedDate]);

  useEffect(() => {
    if (openPopover === "calendar") {
      setViewYear(selectedDate.getFullYear());
      setViewMonth(selectedDate.getMonth());
    }
  }, [openPopover, selectedDate]);

  // Reposition popover on open / resize / scroll
  useEffect(() => {
    if (!openPopover) {
      setPopoverCoords(null);
      return;
    }

    const updatePosition = () => {
      if (openPopover === "calendar" && dateTriggerRef.current) {
        setPopoverCoords(
          computePopoverCoords(dateTriggerRef.current, 288, 324, "left")
        );
      } else if (openPopover === "time" && timeContainerRef.current) {
        setPopoverCoords(
          computePopoverCoords(timeContainerRef.current, 212, 248, "right")
        );
      }
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [openPopover]);

  // Scroll selected hour/minute into view when time popover opens
  useEffect(() => {
    if (openPopover !== "time") return;
    const frame = requestAnimationFrame(() => {
      activeHourBtnRef.current?.scrollIntoView({ block: "center" });
      activeMinuteBtnRef.current?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [openPopover]);

  // Close popover on outside click or Escape (capture phase so parent Modal stays open)
  useEffect(() => {
    if (!openPopover) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        dateTriggerRef.current?.contains(target) ||
        timeContainerRef.current?.contains(target)
      ) {
        return;
      }
      setOpenPopover(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpenPopover(null);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [openPopover]);

  const updateDate = (next: Date) => {
    onChange(formatLocalDateTime(next));
  };

  const handleSelectDay = (year: number, month: number, day: number) => {
    const next = new Date(
      year,
      month,
      day,
      selectedDate.getHours(),
      selectedDate.getMinutes(),
      0,
      0
    );
    updateDate(next);
    setOpenPopover(null);
  };

  const handleSelectHour = (hour: number) => {
    const next = new Date(selectedDate);
    next.setHours(hour);
    updateDate(next);
  };

  const handleSelectMinute = (minute: number) => {
    const next = new Date(selectedDate);
    next.setMinutes(minute);
    updateDate(next);
  };

  const commitHourDraft = (raw: string) => {
    const digits = raw.replace(/\D/g, "");
    if (!digits) {
      setHourDraft(pad(selectedDate.getHours()));
      return;
    }
    const clamped = Math.min(23, Math.max(0, Number(digits)));
    handleSelectHour(clamped);
    setHourDraft(pad(clamped));
  };

  const commitMinuteDraft = (raw: string) => {
    const digits = raw.replace(/\D/g, "");
    if (!digits) {
      setMinuteDraft(pad(selectedDate.getMinutes()));
      return;
    }
    const clamped = Math.min(59, Math.max(0, Number(digits)));
    handleSelectMinute(clamped);
    setMinuteDraft(pad(clamped));
  };

  const stepHour = (delta: number) => {
    const nextHour = (selectedDate.getHours() + delta + 24) % 24;
    handleSelectHour(nextHour);
  };

  const stepMinute = (delta: number) => {
    const nextMinute = (selectedDate.getMinutes() + delta + 60) % 60;
    handleSelectMinute(nextMinute);
  };

  // Quick presets
  const applyNow = () => {
    updateDate(new Date());
    setOpenPopover(null);
  };

  const applyMinusOneHour = () => {
    const next = new Date(Date.now() - 60 * 60 * 1000);
    updateDate(next);
    setOpenPopover(null);
  };

  const applyYesterday = () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(selectedDate.getHours(), selectedDate.getMinutes(), 0, 0);
    updateDate(yesterday);
    setOpenPopover(null);
  };

  const today = useMemo(() => new Date(), []);
  const yesterday = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d;
  }, []);

  const isSelectedToday = isSameDay(selectedDate, today);
  const isSelectedYesterday = isSameDay(selectedDate, yesterday);

  const formattedDateLabel = useMemo(() => {
    const formatted = new Intl.DateTimeFormat("pl-PL", {
      weekday: "short",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(selectedDate);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }, [selectedDate]);

  // Calendar grid (6 weeks or 5 weeks, Monday-first)
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startWeekday = (firstOfMonth.getDay() + 6) % 7; // 0 = Mon .. 6 = Sun
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: Array<{
      year: number;
      month: number;
      day: number;
      inCurrentMonth: boolean;
    }> = [];

    for (let i = startWeekday - 1; i >= 0; i--) {
      const prevDate = new Date(viewYear, viewMonth - 1, daysInPrevMonth - i);
      cells.push({
        year: prevDate.getFullYear(),
        month: prevDate.getMonth(),
        day: prevDate.getDate(),
        inCurrentMonth: false,
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        year: viewYear,
        month: viewMonth,
        day: d,
        inCurrentMonth: true,
      });
    }

    const remaining = (7 - (cells.length % 7)) % 7;
    for (let d = 1; d <= remaining; d++) {
      const nextDate = new Date(viewYear, viewMonth + 1, d);
      cells.push({
        year: nextDate.getFullYear(),
        month: nextDate.getMonth(),
        day: nextDate.getDate(),
        inCurrentMonth: false,
      });
    }

    return cells;
  }, [viewYear, viewMonth]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  // Ensure exact current minute is always selectable in the minute list
  const minuteOptions = useMemo(() => {
    const cur = selectedDate.getMinutes();
    if (MINUTE_STEPS.includes(cur)) return MINUTE_STEPS;
    return [...MINUTE_STEPS, cur].sort((a, b) => a - b);
  }, [selectedDate]);

  return (
    <div className={cn("space-y-2", className)}>
      {/* Main row: Date picker button + Time control */}
      <div className="flex flex-col sm:flex-row gap-2">
        {/* Date trigger */}
        <button
          ref={dateTriggerRef}
          id={baseId}
          type="button"
          disabled={disabled}
          aria-haspopup="dialog"
          aria-expanded={openPopover === "calendar"}
          aria-label="Wybierz datę"
          onClick={() =>
            setOpenPopover((prev) => (prev === "calendar" ? null : "calendar"))
          }
          className={cn(
            "flex-1 flex items-center justify-between gap-2.5 h-10 rounded-xl px-3.5 text-left text-xs font-medium",
            "border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950",
            "text-slate-900 dark:text-neutral-100 hover:bg-white dark:hover:bg-neutral-950/80",
            "outline-none focus:outline-none focus:bg-white dark:focus:bg-neutral-950",
            "focus:border-brand-500 dark:focus:border-brand-500/50 focus:ring-2 focus:ring-brand-500/20 dark:focus:ring-brand-500/40",
            "transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50",
            openPopover === "calendar" &&
              "border-brand-500 dark:border-brand-500/50 ring-2 ring-brand-500/20 dark:ring-brand-500/40 bg-white dark:bg-neutral-950"
          )}
        >
          <span className="flex items-center gap-2 truncate">
            <Calendar className="h-4 w-4 text-brand-600 dark:text-brand-400 shrink-0" />
            <span className="truncate">{formattedDateLabel}</span>
          </span>
          {isSelectedToday && (
            <span className="shrink-0 rounded-md bg-brand-50 dark:bg-brand-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700 dark:text-brand-300">
              Dziś
            </span>
          )}
          {isSelectedYesterday && (
            <span className="shrink-0 rounded-md bg-slate-200/70 dark:bg-neutral-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-neutral-300">
              Wczoraj
            </span>
          )}
        </button>

        {/* Time input + time popover trigger */}
        <div
          ref={timeContainerRef}
          className={cn(
            "flex items-center h-10 rounded-xl px-2.5 gap-1 shrink-0",
            "border border-slate-200 dark:border-transparent bg-slate-50/60 dark:bg-neutral-950",
            "focus-within:bg-white dark:focus-within:bg-neutral-950",
            "focus-within:border-brand-500 dark:focus-within:border-brand-500/50",
            "focus-within:ring-2 focus-within:ring-brand-500/20 dark:focus-within:ring-brand-500/40",
            "transition-colors",
            openPopover === "time" &&
              "border-brand-500 dark:border-brand-500/50 ring-2 ring-brand-500/20 dark:ring-brand-500/40 bg-white dark:bg-neutral-950"
          )}
        >
          <button
            type="button"
            disabled={disabled}
            aria-haspopup="dialog"
            aria-expanded={openPopover === "time"}
            aria-label="Wybierz godzinę z listy"
            title="Wybierz godzinę z listy"
            onClick={() =>
              setOpenPopover((prev) => (prev === "time" ? null : "time"))
            }
            className="p-1 rounded-lg text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-950/60 outline-none focus:outline-none transition-colors cursor-pointer disabled:opacity-50"
          >
            <Clock className="h-4 w-4" />
          </button>

          <input
            type="text"
            inputMode="numeric"
            maxLength={2}
            disabled={disabled}
            aria-label="Godzina"
            value={hourDraft}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setHourDraft(e.target.value.replace(/\D/g, ""))}
            onBlur={() => commitHourDraft(hourDraft)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") {
                e.preventDefault();
                stepHour(1);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                stepHour(-1);
              } else if (e.key === "Enter") {
                commitHourDraft(hourDraft);
              }
            }}
            className="w-7 text-center text-xs font-semibold tabular-nums bg-transparent text-slate-900 dark:text-neutral-100 outline-none focus:outline-none rounded-md py-1 focus:bg-brand-50 dark:focus:bg-brand-950/60"
          />

          <span
            className="text-xs font-bold text-slate-400 dark:text-neutral-500 select-none"
            aria-hidden="true"
          >
            :
          </span>

          <input
            type="text"
            inputMode="numeric"
            maxLength={2}
            disabled={disabled}
            aria-label="Minuta"
            value={minuteDraft}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setMinuteDraft(e.target.value.replace(/\D/g, ""))}
            onBlur={() => commitMinuteDraft(minuteDraft)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") {
                e.preventDefault();
                stepMinute(1);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                stepMinute(-1);
              } else if (e.key === "Enter") {
                commitMinuteDraft(minuteDraft);
              }
            }}
            className="w-7 text-center text-xs font-semibold tabular-nums bg-transparent text-slate-900 dark:text-neutral-100 outline-none focus:outline-none rounded-md py-1 focus:bg-brand-50 dark:focus:bg-brand-950/60"
          />
        </div>
      </div>

      {/* Quick shortcut pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={applyNow}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 hover:border-brand-300 hover:text-brand-700 hover:bg-brand-50/50 dark:hover:bg-neutral-700/80 dark:hover:text-brand-300 outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/30 transition-colors cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="h-3 w-3" />
          Teraz
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={applyMinusOneHour}
          className="inline-flex items-center rounded-lg px-2.5 py-1 text-[11px] font-medium border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 hover:border-brand-300 hover:text-brand-700 hover:bg-brand-50/50 dark:hover:bg-neutral-700/80 dark:hover:text-brand-300 outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/30 transition-colors cursor-pointer disabled:opacity-50"
        >
          Godzinę temu
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={applyYesterday}
          className="inline-flex items-center rounded-lg px-2.5 py-1 text-[11px] font-medium border border-slate-200/80 dark:border-transparent bg-white dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 hover:border-brand-300 hover:text-brand-700 hover:bg-brand-50/50 dark:hover:bg-neutral-700/80 dark:hover:text-brand-300 outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/30 transition-colors cursor-pointer disabled:opacity-50"
        >
          Wczoraj
        </button>
      </div>

      {/* Calendar Popover via Portal */}
      {openPopover === "calendar" &&
        popoverCoords &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Kalendarz"
            style={{
              position: "fixed",
              top: popoverCoords.top,
              left: popoverCoords.left,
              width: 288,
            }}
            className={cn(
              "z-[100] rounded-2xl p-3.5 shadow-2xl",
              "border border-slate-200/90 bg-white text-slate-900",
              "dark:border-neutral-700/60 dark:bg-neutral-800 dark:text-neutral-100",
              popoverCoords.placement === "down"
                ? "kf-dialog-pop-down-in"
                : "kf-dialog-pop-up-in"
            )}
          >
            {/* Month / Year header */}
            <div className="flex items-center justify-between mb-3">
              <button
                type="button"
                onClick={goPrevMonth}
                aria-label="Poprzedni miesiąc"
                className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-neutral-700/70 dark:hover:text-white outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40 transition-colors cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-xs font-bold tracking-tight text-slate-900 dark:text-white">
                {MONTHS_PL[viewMonth]} {viewYear}
              </span>
              <button
                type="button"
                onClick={goNextMonth}
                aria-label="Następny miesiąc"
                className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-neutral-700/70 dark:hover:text-white outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40 transition-colors cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Weekday labels */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {WEEKDAYS_PL.map((dayName) => (
                <div
                  key={dayName}
                  className="text-center text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-400 py-1"
                >
                  {dayName}
                </div>
              ))}
            </div>

            {/* Days grid */}
            <div className="grid grid-cols-7 gap-1">
              {calendarDays.map((cell) => {
                const cellDate = new Date(cell.year, cell.month, cell.day);
                const isSelected = isSameDay(cellDate, selectedDate);
                const isToday = isSameDay(cellDate, today);

                return (
                  <button
                    key={`${cell.year}-${cell.month}-${cell.day}`}
                    type="button"
                    onClick={() =>
                      handleSelectDay(cell.year, cell.month, cell.day)
                    }
                    className={cn(
                      "h-8 w-full rounded-xl text-xs font-medium tabular-nums outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40 transition-colors cursor-pointer",
                      isSelected
                        ? "bg-brand-500 text-white font-bold shadow-sm hover:bg-brand-600 dark:bg-brand-500 dark:text-neutral-950 dark:hover:bg-brand-400"
                        : cell.inCurrentMonth
                        ? "text-slate-800 hover:bg-slate-100 dark:text-neutral-100 dark:hover:bg-neutral-700/70"
                        : "text-slate-300 hover:bg-slate-50 dark:text-neutral-600 dark:hover:bg-neutral-700/40",
                      isToday &&
                        !isSelected &&
                        "ring-1 ring-inset ring-brand-500/60 text-brand-700 dark:text-brand-300 font-semibold"
                    )}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Footer shortcut */}
            <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-neutral-700/70 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  handleSelectDay(
                    now.getFullYear(),
                    now.getMonth(),
                    now.getDate()
                  );
                }}
                className="text-[11px] font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300 cursor-pointer outline-none focus:outline-none"
              >
                Dzisiaj
              </button>
              <button
                type="button"
                onClick={() => setOpenPopover(null)}
                className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200 cursor-pointer outline-none focus:outline-none"
              >
                Zamknij
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* Time Popover via Portal */}
      {openPopover === "time" &&
        popoverCoords &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Wybór godziny"
            style={{
              position: "fixed",
              top: popoverCoords.top,
              left: popoverCoords.left,
              width: 212,
            }}
            className={cn(
              "z-[100] rounded-2xl p-3 shadow-2xl",
              "border border-slate-200/90 bg-white text-slate-900",
              "dark:border-neutral-700/60 dark:bg-neutral-800 dark:text-neutral-100",
              popoverCoords.placement === "down"
                ? "kf-dialog-pop-down-in"
                : "kf-dialog-pop-up-in"
            )}
          >
            <div className="grid grid-cols-2 gap-2">
              {/* Hours column */}
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-400 text-center pb-1.5">
                  Godz.
                </div>
                <div className="max-h-48 overflow-y-auto space-y-0.5 pr-1">
                  {HOURS.map((hour) => {
                    const active = selectedDate.getHours() === hour;
                    return (
                      <button
                        key={hour}
                        ref={active ? activeHourBtnRef : undefined}
                        type="button"
                        onClick={() => handleSelectHour(hour)}
                        className={cn(
                          "w-full py-1.5 rounded-lg text-xs font-medium tabular-nums outline-none focus:outline-none transition-colors cursor-pointer",
                          active
                            ? "bg-brand-500 text-white font-bold dark:bg-brand-500 dark:text-neutral-950"
                            : "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-700/70"
                        )}
                      >
                        {pad(hour)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Minutes column */}
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-400 text-center pb-1.5">
                  Min.
                </div>
                <div className="max-h-48 overflow-y-auto space-y-0.5 pr-1">
                  {minuteOptions.map((minute) => {
                    const active = selectedDate.getMinutes() === minute;
                    return (
                      <button
                        key={minute}
                        ref={active ? activeMinuteBtnRef : undefined}
                        type="button"
                        onClick={() => {
                          handleSelectMinute(minute);
                          setOpenPopover(null);
                        }}
                        className={cn(
                          "w-full py-1.5 rounded-lg text-xs font-medium tabular-nums outline-none focus:outline-none transition-colors cursor-pointer",
                          active
                            ? "bg-brand-500 text-white font-bold dark:bg-brand-500 dark:text-neutral-950"
                            : "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-700/70"
                        )}
                      >
                        {pad(minute)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
