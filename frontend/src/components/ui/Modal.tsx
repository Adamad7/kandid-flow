import React, { useEffect } from "react";
import { X } from "lucide-react";
import { cn } from "../../lib/utils";

// Reference-counted viewport scroll lock so stacked modals (e.g. StatusTransitionModal
// opened on top of JobDetailsModal) keep background scrolling completely locked until the last modal closes.
let activeScrollLocks = 0;
let savedScrollY = 0;
let savedHtmlOverflow = "";
let savedHtmlPaddingRight = "";
let savedBodyOverflow = "";
let savedBodyPosition = "";
let savedBodyTop = "";
let savedBodyLeft = "";
let savedBodyRight = "";

function acquireScrollLock(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (activeScrollLocks === 0) {
    const html = document.documentElement;
    const body = document.body;

    savedScrollY = window.scrollY;
    savedHtmlOverflow = html.style.overflow;
    savedHtmlPaddingRight = html.style.paddingRight;
    savedBodyOverflow = body.style.overflow;
    savedBodyPosition = body.style.position;
    savedBodyTop = body.style.top;
    savedBodyLeft = body.style.left;
    savedBodyRight = body.style.right;

    const prevClientWidth = html.clientWidth;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${savedScrollY}px`;
    body.style.left = "0";
    body.style.right = "0";

    const widthDelta = html.clientWidth - prevClientWidth;
    if (widthDelta > 0) {
      html.style.paddingRight = `${widthDelta}px`;
    }
  }
  activeScrollLocks += 1;
}

function releaseScrollLock(): void {
  if (typeof document === "undefined" || typeof window === "undefined" || activeScrollLocks === 0) {
    return;
  }
  activeScrollLocks -= 1;
  if (activeScrollLocks === 0) {
    const html = document.documentElement;
    const body = document.body;

    html.style.overflow = savedHtmlOverflow;
    html.style.paddingRight = savedHtmlPaddingRight;
    body.style.overflow = savedBodyOverflow;
    body.style.position = savedBodyPosition;
    body.style.top = savedBodyTop;
    body.style.left = savedBodyLeft;
    body.style.right = savedBodyRight;

    window.scrollTo(0, savedScrollY);
  }
}

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  contentClassName?: string;
  hideHeaderDivider?: boolean;
  maxWidth?: "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | "5xl" | "full";
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  className,
  style,
  contentClassName,
  hideHeaderDivider = false,
  maxWidth = "lg",
}) => {
  useEffect(() => {
    if (!isOpen) return;
    acquireScrollLock();
    return () => {
      releaseScrollLock();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const maxWidthStyles = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-xl",
    "2xl": "max-w-2xl",
    "3xl": "max-w-3xl",
    "4xl": "max-w-4xl",
    "5xl": "max-w-5xl",
    full: "max-w-[95vw] w-[95vw] h-[92vh]",
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto overscroll-contain">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/60 dark:bg-black/75 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Dialog */}
      <div
        className={cn(
          "relative z-10 w-full overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xl transition-all flex flex-col max-h-[90vh] dark:border-transparent dark:bg-neutral-900 dark:text-neutral-100",
          maxWidthStyles[maxWidth],
          className
        )}
        style={style}
        role="dialog"
        aria-modal="true"
      >
        {(title || description) && (
          <div
            className={cn(
              "flex items-start justify-between px-6 pt-6",
              hideHeaderDivider
                ? "pb-2"
                : "border-b border-slate-100 dark:border-neutral-800 pb-4"
            )}
          >
            <div>
              {title && (
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  {title}
                </h3>
              )}
              {description && (
                <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">{description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-brand-500/30 cursor-pointer transition-colors"
              aria-label="Zamknij"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        )}

        <div className={cn("overflow-y-auto overscroll-contain p-6 flex-1", contentClassName)}>{children}</div>
      </div>
    </div>
  );
};
