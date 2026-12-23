import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "../../lib/utils";

export interface PillSelectOption<T extends string = string> {
  value: T;
  label: string;
  shortLabel?: string;
  dotClassName?: string;
  disabled?: boolean;
}

export interface PillSelectProps<T extends string = string> {
  value: T;
  options: PillSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  title?: string;
  leading?: React.ReactNode;
  chevronClassName?: string;
  triggerClassName?: string;
  menuMinWidth?: number;
  disabled?: boolean;
}

interface MenuCoords {
  top: number;
  left: number;
  minWidth: number;
  placement: "down" | "up";
}

function computeMenuCoords(
  anchor: HTMLElement,
  minWidth: number,
  estimatedHeight: number
): MenuCoords {
  const rect = anchor.getBoundingClientRect();
  const gap = 6;
  const margin = 12;
  const width = Math.max(rect.width, minWidth);

  const spaceBelow = window.innerHeight - rect.bottom;
  const placement: "down" | "up" =
    spaceBelow >= estimatedHeight + gap || spaceBelow >= rect.top ? "down" : "up";

  const top =
    placement === "down"
      ? rect.bottom + gap
      : Math.max(margin, rect.top - estimatedHeight - gap);

  const left = Math.min(
    Math.max(margin, rect.left),
    window.innerWidth - width - margin
  );

  return { top, left, minWidth: width, placement };
}

export function PillSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  title,
  leading,
  chevronClassName,
  triggerClassName,
  menuMinWidth = 160,
  disabled = false,
}: PillSelectProps<T>): React.ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!isOpen) {
      setCoords(null);
      return;
    }

    const updatePosition = () => {
      if (!triggerRef.current) return;
      const estimatedHeight = Math.min(280, options.length * 34 + 12);
      setCoords(computeMenuCoords(triggerRef.current, menuMinWidth, estimatedHeight));
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, menuMinWidth, options.length]);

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
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        title={title}
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          "inline-flex items-center justify-between gap-1.5 whitespace-nowrap shrink-0 outline-none focus:outline-none focus:ring-2 focus:ring-brand-500/40 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50",
          triggerClassName
        )}
      >
        <span className="inline-flex items-center gap-1.5 leading-none">
          {leading}
          <span>{selectedOption?.shortLabel ?? selectedOption?.label ?? value}</span>
        </span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 transition-transform duration-150",
            isOpen && "rotate-180",
            chevronClassName
          )}
        />
      </button>

      {isOpen &&
        coords &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              minWidth: coords.minWidth,
            }}
            className={cn(
              "z-[100] rounded-xl p-1.5 shadow-2xl max-h-72 overflow-y-auto",
              "border border-slate-200/90 bg-white text-slate-900",
              "dark:border-neutral-700/60 dark:bg-neutral-800 dark:text-neutral-100",
              coords.placement === "down"
                ? "kf-dialog-pop-down-in"
                : "kf-dialog-pop-up-in"
            )}
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={opt.disabled}
                  onClick={() => {
                    if (opt.disabled) return;
                    if (opt.value !== value) {
                      onChange(opt.value);
                    }
                    setIsOpen(false);
                  }}
                  className={cn(
                    "w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-left outline-none focus:outline-none transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
                    isSelected
                      ? "bg-brand-50/80 text-brand-700 font-semibold dark:bg-brand-950/60 dark:text-brand-300"
                      : "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-700/70"
                  )}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    {opt.dotClassName && (
                      <span
                        className={cn("h-2 w-2 rounded-full shrink-0", opt.dotClassName)}
                      />
                    )}
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {isSelected && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-brand-600 dark:text-brand-400" />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
