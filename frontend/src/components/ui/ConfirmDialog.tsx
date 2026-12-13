import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Info, Trash2 } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "./Button";
import type { AnchorRect, ConfirmVariant } from "./FeedbackProvider";

export interface ConfirmDialogProps {
  isOpen: boolean;
  dialogKey?: number;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
  anchorRect?: AnchorRect | null;
  isConfirming: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

interface DialogCoords {
  top: number;
  left: number;
  placement: "bottom" | "top";
  align: "left" | "right";
}

interface DialogSnapshot {
  dialogKey: number;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel: string;
  variant: ConfirmVariant;
  anchorRect?: AnchorRect | null;
}

type DialogPhase = "closed" | "open" | "exiting";

const VIEWPORT_PADDING = 12;
const ANCHOR_GAP = 8;
const DESKTOP_BREAKPOINT = 640;
const EXIT_DURATION_MS = 120;

const VARIANT_CONFIG: Record<
  ConfirmVariant,
  {
    icon: React.ComponentType<{ className?: string }>;
    badgeClassName: string;
  }
> = {
  destructive: {
    icon: Trash2,
    badgeClassName:
      "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400",
  },
  warning: {
    icon: AlertTriangle,
    badgeClassName:
      "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
  },
  default: {
    icon: Info,
    badgeClassName:
      "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400",
  },
};

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  dialogKey = 0,
  title,
  description,
  confirmLabel = "Potwierdź",
  cancelLabel = "Anuluj",
  variant = "default",
  anchorRect,
  isConfirming,
  onConfirm,
  onCancel,
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);

  const [phase, setPhase] = useState<DialogPhase>(isOpen ? "open" : "closed");
  const [snapshot, setSnapshot] = useState<DialogSnapshot>({
    dialogKey,
    title,
    description,
    confirmLabel,
    cancelLabel,
    variant,
    anchorRect,
  });

  if (isOpen && phase !== "open") {
    setPhase("open");
  } else if (!isOpen && phase === "open") {
    setPhase("exiting");
  }

  if (
    isOpen &&
    (snapshot.dialogKey !== dialogKey ||
      snapshot.title !== title ||
      snapshot.description !== description ||
      snapshot.confirmLabel !== confirmLabel ||
      snapshot.cancelLabel !== cancelLabel ||
      snapshot.variant !== variant ||
      snapshot.anchorRect !== anchorRect)
  ) {
    setSnapshot({
      dialogKey,
      title,
      description,
      confirmLabel,
      cancelLabel,
      variant,
      anchorRect,
    });
  }

  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= DESKTOP_BREAKPOINT : true
  );
  const [coords, setCoords] = useState<DialogCoords | null>(null);

  const isExiting = phase === "exiting";
  const isAnchored = isDesktop && Boolean(snapshot.anchorRect);

  useEffect(() => {
    if (phase !== "exiting") return;
    const timerId = window.setTimeout(() => {
      setPhase("closed");
      setCoords(null);
    }, EXIT_DURATION_MS);
    return () => window.clearTimeout(timerId);
  }, [phase]);

  useLayoutEffect(() => {
    if (phase === "closed") {
      setCoords(null);
      return;
    }

    if (phase === "exiting") {
      return;
    }

    const activeAnchor = snapshot.anchorRect;

    const updateLayout = () => {
      const desktop = window.innerWidth >= DESKTOP_BREAKPOINT;
      setIsDesktop(desktop);

      if (!desktop || !activeAnchor) {
        setCoords(null);
        return;
      }

      const dialogEl = dialogRef.current;
      if (!dialogEl) return;

      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;
      const width = dialogEl.offsetWidth;
      const height = dialogEl.offsetHeight;

      const triggerCenter = activeAnchor.left + activeAnchor.width / 2;
      const align: "left" | "right" =
        triggerCenter > viewportW / 2 ? "right" : "left";
      let left =
        align === "right" ? activeAnchor.right - width : activeAnchor.left;

      left = Math.min(
        Math.max(VIEWPORT_PADDING, left),
        Math.max(VIEWPORT_PADDING, viewportW - width - VIEWPORT_PADDING)
      );

      let placement: "bottom" | "top" = "bottom";
      let top = activeAnchor.bottom + ANCHOR_GAP;
      if (top + height > viewportH - VIEWPORT_PADDING) {
        placement = "top";
        top = activeAnchor.top - height - ANCHOR_GAP;
      }
      top = Math.min(
        Math.max(VIEWPORT_PADDING, top),
        Math.max(VIEWPORT_PADDING, viewportH - height - VIEWPORT_PADDING)
      );

      setCoords({ top, left, placement, align });
    };

    updateLayout();
    window.addEventListener("resize", updateLayout);
    return () => window.removeEventListener("resize", updateLayout);
  }, [
    phase,
    snapshot.dialogKey,
    snapshot.anchorRect,
    snapshot.title,
    snapshot.description,
    snapshot.confirmLabel,
    snapshot.cancelLabel,
  ]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!isConfirming) {
          onCancel();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [isOpen, isConfirming, onCancel]);

  useEffect(() => {
    if (!isOpen) return;
    const rafId = window.requestAnimationFrame(() => {
      cancelButtonRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen, snapshot.dialogKey]);

  if (phase === "closed" || typeof document === "undefined") {
    return null;
  }

  const { icon: VariantIcon, badgeClassName } = VARIANT_CONFIG[snapshot.variant];

  const handleBackdropClick = () => {
    if (isOpen && !isConfirming) {
      onCancel();
    }
  };

  const animationClass = isExiting
    ? isAnchored
      ? coords?.placement === "top"
        ? "kf-dialog-pop-up-out"
        : "kf-dialog-pop-down-out"
      : "kf-dialog-center-out"
    : isAnchored
    ? coords
      ? coords.placement === "top"
        ? "kf-dialog-pop-up-in"
        : "kf-dialog-pop-down-in"
      : ""
    : "kf-dialog-center-in";

  const transformOrigin =
    isAnchored && coords
      ? `${coords.placement === "top" ? "bottom" : "top"} ${coords.align}`
      : "center";

  const panelContent = (
    <div
      key={snapshot.dialogKey}
      ref={dialogRef}
      data-kf-confirm-dialog="true"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={snapshot.description ? descriptionId : undefined}
      style={{
        ...(isAnchored && coords
          ? { top: `${coords.top}px`, left: `${coords.left}px` }
          : undefined),
        transformOrigin,
      }}
      className={cn(
        "rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xl shadow-slate-900/10 text-slate-900 dark:border-transparent dark:bg-neutral-900 dark:text-neutral-100 dark:ring-1 dark:ring-white/10 dark:shadow-2xl dark:shadow-black/60 will-change-[transform,opacity]",
        isAnchored
          ? cn(
              "fixed z-[10001] w-[min(340px,calc(100vw-24px))]",
              !coords && !isExiting && "opacity-0 pointer-events-none"
            )
          : "relative z-10 w-full max-w-[380px]",
        isExiting && "pointer-events-none",
        animationClass
      )}
    >
      <div className="flex items-start gap-3">
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
            badgeClassName
          )}
          aria-hidden="true"
        >
          <VariantIcon className="h-[18px] w-[18px]" />
        </div>

        <div className="min-w-0 flex-1">
          <h3
            id={titleId}
            className="text-sm font-bold leading-snug text-slate-900 dark:text-neutral-100"
          >
            {snapshot.title}
          </h3>
          {snapshot.description && (
            <p
              id={descriptionId}
              className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-neutral-400 break-words"
            >
              {snapshot.description}
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-end gap-2">
        <Button
          ref={cancelButtonRef}
          type="button"
          variant="secondary"
          size="sm"
          disabled={isConfirming || isExiting}
          onClick={onCancel}
        >
          {snapshot.cancelLabel}
        </Button>
        <Button
          type="button"
          variant={snapshot.variant === "destructive" ? "destructive" : "primary"}
          size="sm"
          disabled={isExiting}
          isLoading={isConfirming}
          onClick={onConfirm}
        >
          {snapshot.confirmLabel}
        </Button>
      </div>
    </div>
  );

  if (isAnchored) {
    return createPortal(
      <>
        <div
          data-kf-confirm-backdrop="true"
          className={cn(
            "fixed inset-0 z-[10000] bg-slate-900/15 dark:bg-black/35",
            isExiting ? "kf-backdrop-out pointer-events-none" : "kf-backdrop-in"
          )}
          onClick={handleBackdropClick}
          aria-hidden="true"
        />
        {panelContent}
      </>,
      document.body
    );
  }

  return createPortal(
    <div
      className={cn(
        "fixed inset-0 z-[10000] flex items-center justify-center p-4",
        isExiting && "pointer-events-none"
      )}
    >
      <div
        data-kf-confirm-backdrop="true"
        className={cn(
          "fixed inset-0 bg-slate-900/50 dark:bg-black/70 backdrop-blur-sm",
          isExiting ? "kf-backdrop-out pointer-events-none" : "kf-backdrop-in"
        )}
        onClick={handleBackdropClick}
        aria-hidden="true"
      />
      {panelContent}
    </div>,
    document.body
  );
};
