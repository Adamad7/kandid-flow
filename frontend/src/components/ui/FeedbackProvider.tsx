import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { ToastContainer } from "./ToastContainer";

export interface AnchorRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export type ConfirmVariant = "destructive" | "warning" | "default";

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
  anchorRect?: AnchorRect | null;
  onConfirm?: () => Promise<void> | void;
}

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  message: string;
  title?: string;
  durationMs: number;
}

export interface ShowToastOptions {
  variant?: ToastVariant;
  message: string;
  title?: string;
  durationMs?: number;
}

export interface ToastShortcutOptions {
  title?: string;
  durationMs?: number;
}

export interface ToastApi {
  show: (options: ShowToastOptions) => string;
  success: (message: string, options?: ToastShortcutOptions) => string;
  error: (message: string, options?: ToastShortcutOptions) => string;
  warning: (message: string, options?: ToastShortcutOptions) => string;
  info: (message: string, options?: ToastShortcutOptions) => string;
  dismiss: (id: string) => void;
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

export function toAnchorRect(
  element: HTMLElement | null | undefined
): AnchorRect | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  return {
    top: rect.top,
    left: rect.left,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

const MAX_TOASTS = 4;

const DEFAULT_DURATION_MS: Record<ToastVariant, number> = {
  success: 4000,
  info: 4000,
  warning: 6000,
  error: 6000,
};

interface ActiveConfirmRequest {
  id: number;
  options: ConfirmOptions;
  resolve: (confirmed: boolean) => void;
}

interface ConfirmDialogState {
  id: number;
  options: ConfirmOptions;
  isConfirming: boolean;
}

const ConfirmContext = createContext<ConfirmFn | null>(null);
const ToastContext = createContext<ToastApi | null>(null);

export const FeedbackProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(
    null
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const activeConfirmRef = useRef<ActiveConfirmRequest | null>(null);
  const nextConfirmIdRef = useRef<number>(1);
  const nextToastIdRef = useRef<number>(1);

  useEffect(() => {
    return () => {
      if (activeConfirmRef.current) {
        activeConfirmRef.current.resolve(false);
        activeConfirmRef.current = null;
      }
    };
  }, []);

  const confirm = useCallback<ConfirmFn>((options) => {
    if (activeConfirmRef.current) {
      activeConfirmRef.current.resolve(false);
      activeConfirmRef.current = null;
    }

    const requestId = nextConfirmIdRef.current++;

    return new Promise<boolean>((resolve) => {
      activeConfirmRef.current = {
        id: requestId,
        options,
        resolve,
      };
      setConfirmState({
        id: requestId,
        options,
        isConfirming: false,
      });
    });
  }, []);

  const handleCancel = useCallback(() => {
    const active = activeConfirmRef.current;
    if (!active) return;

    activeConfirmRef.current = null;
    setConfirmState(null);
    active.resolve(false);
  }, []);

  const handleConfirm = useCallback(async () => {
    const active = activeConfirmRef.current;
    if (!active) return;

    const { onConfirm } = active.options;
    if (!onConfirm) {
      activeConfirmRef.current = null;
      setConfirmState(null);
      active.resolve(true);
      return;
    }

    setConfirmState((prev) => (prev ? { ...prev, isConfirming: true } : prev));

    try {
      await onConfirm();
      if (activeConfirmRef.current?.id === active.id) {
        activeConfirmRef.current = null;
        setConfirmState(null);
      }
      active.resolve(true);
    } catch {
      if (activeConfirmRef.current?.id === active.id) {
        activeConfirmRef.current = null;
        setConfirmState(null);
      }
      active.resolve(false);
    }
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const show = useCallback((options: ShowToastOptions): string => {
    const variant: ToastVariant = options.variant ?? "info";
    const id = `toast-${nextToastIdRef.current++}`;
    const durationMs = options.durationMs ?? DEFAULT_DURATION_MS[variant];

    const newItem: ToastItem = {
      id,
      variant,
      message: options.message,
      title: options.title,
      durationMs,
    };

    setToasts((prev) => [...prev.slice(-(MAX_TOASTS - 1)), newItem]);
    return id;
  }, []);

  const toastApi = useMemo<ToastApi>(
    () => ({
      show,
      success: (message, options) =>
        show({ variant: "success", message, ...options }),
      error: (message, options) =>
        show({ variant: "error", message, ...options }),
      warning: (message, options) =>
        show({ variant: "warning", message, ...options }),
      info: (message, options) => show({ variant: "info", message, ...options }),
      dismiss,
    }),
    [dismiss, show]
  );

  return (
    <ConfirmContext.Provider value={confirm}>
      <ToastContext.Provider value={toastApi}>
        {children}
        <ConfirmDialog
          isOpen={confirmState !== null}
          dialogKey={confirmState?.id ?? 0}
          title={confirmState?.options.title ?? ""}
          description={confirmState?.options.description}
          confirmLabel={confirmState?.options.confirmLabel}
          cancelLabel={confirmState?.options.cancelLabel}
          variant={confirmState?.options.variant}
          anchorRect={confirmState?.options.anchorRect}
          isConfirming={confirmState?.isConfirming ?? false}
          onConfirm={handleConfirm}
          onCancel={handleCancel}
        />
        <ToastContainer toasts={toasts} onDismiss={dismiss} />
      </ToastContext.Provider>
    </ConfirmContext.Provider>
  );
};

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error("useConfirm must be used within a FeedbackProvider");
  }
  return ctx;
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a FeedbackProvider");
  }
  return ctx;
}
