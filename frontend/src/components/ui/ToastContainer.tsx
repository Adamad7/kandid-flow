import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { cn } from "../../lib/utils";
import type { ToastItem, ToastVariant } from "./FeedbackProvider";

export interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const TOAST_VARIANT_STYLES: Record<
  ToastVariant,
  {
    icon: React.ComponentType<{ className?: string }>;
    badgeClassName: string;
  }
> = {
  success: {
    icon: CheckCircle2,
    badgeClassName:
      "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
  },
  error: {
    icon: AlertCircle,
    badgeClassName:
      "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400",
  },
  warning: {
    icon: AlertTriangle,
    badgeClassName:
      "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
  },
  info: {
    icon: Info,
    badgeClassName:
      "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400",
  },
};

interface ToastCardProps {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}

const EXIT_DURATION_MS = 150;

const ToastCard: React.FC<ToastCardProps> = ({ toast, onDismiss }) => {
  const [isExiting, setIsExiting] = useState(false);
  const timerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const isExitingRef = useRef<boolean>(false);
  const remainingRef = useRef<number>(toast.durationMs);
  const startedAtRef = useRef<number>(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const triggerExit = useCallback(() => {
    if (isExitingRef.current) return;
    isExitingRef.current = true;
    clearTimer();
    setIsExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      onDismiss(toast.id);
    }, EXIT_DURATION_MS);
  }, [clearTimer, onDismiss, toast.id]);

  const startTimer = useCallback(() => {
    if (isExitingRef.current) return;
    clearTimer();
    if (remainingRef.current <= 0) {
      triggerExit();
      return;
    }
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      triggerExit();
    }, remainingRef.current);
  }, [clearTimer, triggerExit]);

  useEffect(() => {
    remainingRef.current = toast.durationMs;
    startTimer();
    return () => {
      clearTimer();
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [clearTimer, startTimer, toast.durationMs]);

  const handleMouseEnter = () => {
    if (isExitingRef.current) return;
    if (timerRef.current !== null) {
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
      clearTimer();
    }
  };

  const handleMouseLeave = () => {
    if (isExitingRef.current) return;
    startTimer();
  };

  const { icon: VariantIcon, badgeClassName } =
    TOAST_VARIANT_STYLES[toast.variant];
  const role =
    toast.variant === "error" || toast.variant === "warning"
      ? "alert"
      : "status";

  return (
    <div
      className={cn(
        "grid transition-[grid-template-rows,padding] duration-150 ease-out motion-reduce:transition-none",
        isExiting ? "grid-rows-[0fr] pb-0" : "grid-rows-[1fr] pb-2.5"
      )}
    >
      <div className="min-h-0 overflow-hidden px-3 -mx-3">
        <div
          role={role}
          aria-live={role === "alert" ? "assertive" : "polite"}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          className={cn(
            "pointer-events-auto flex items-start gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 text-slate-900 shadow-lg shadow-slate-900/10 will-change-[transform,opacity]",
            "dark:border-transparent dark:bg-neutral-900 dark:text-neutral-100 dark:ring-1 dark:ring-white/10 dark:shadow-2xl dark:shadow-black/60",
            isExiting ? "kf-toast-out pointer-events-none" : "kf-toast-in"
          )}
        >
          <div
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl",
              badgeClassName
            )}
            aria-hidden="true"
          >
            <VariantIcon className="h-4 w-4" />
          </div>

          <div className="min-w-0 flex-1 pt-0.5">
            {toast.title && (
              <p className="text-xs font-bold leading-snug text-slate-900 dark:text-neutral-100">
                {toast.title}
              </p>
            )}
            <p
              className={cn(
                "text-xs leading-relaxed text-slate-600 dark:text-neutral-300 break-words",
                toast.title
                  ? "mt-0.5"
                  : "font-medium text-slate-800 dark:text-neutral-100"
              )}
            >
              {toast.message}
            </p>
          </div>

          <button
            type="button"
            onClick={triggerExit}
            disabled={isExiting}
            aria-label="Zamknij powiadomienie"
            className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const ToastContainer: React.FC<ToastContainerProps> = ({
  toasts,
  onDismiss,
}) => {
  if (toasts.length === 0 || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      className="fixed bottom-2.5 right-5 z-[10010] flex flex-col pt-2 w-[min(380px,calc(100vw-24px))] pointer-events-none"
      aria-label="Powiadomienia"
    >
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>,
    document.body
  );
};
