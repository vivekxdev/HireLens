"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type ToastVariant = "success" | "danger" | "info" | "warning";

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: ToastVariant;
  duration?: number;
}

interface ToastRecord {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
  duration: number;
}

interface ToastContextValue {
  toast: (options: ToastOptions) => void;
  dismiss: (id: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

const toastStyles: Record<
  ToastVariant,
  {
    container: string;
    icon: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  success: {
    container: "border-success-200 bg-surface text-text-primary",
    icon: "text-success-600",
    Icon: CheckCircle2,
  },
  danger: {
    container: "border-danger-200 bg-surface text-text-primary",
    icon: "text-danger-600",
    Icon: AlertCircle,
  },
  info: {
    container: "border-info-200 bg-surface text-text-primary",
    icon: "text-info-600",
    Icon: Info,
  },
  warning: {
    container: "border-warning-200 bg-surface text-text-primary",
    icon: "text-warning-600",
    Icon: AlertTriangle,
  },
};

function ToastCard({
  record,
  onDismiss,
}: {
  record: ToastRecord;
  onDismiss: (id: string) => void;
}) {
  const { id, duration, variant } = record;
  const { container, icon, Icon } = toastStyles[variant];

  React.useEffect(() => {
    if (duration <= 0) return;
    const timeout = window.setTimeout(() => onDismiss(id), duration);
    return () => window.clearTimeout(timeout);
  }, [duration, id, onDismiss]);

  return (
    <div
      role={variant === "danger" ? "alert" : "status"}
      className={cn(
        "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-[var(--radius-card)] border px-4 py-3 shadow-[var(--shadow-popover)]",
        container
      )}
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", icon)} aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-sm font-semibold tracking-[-0.01em] text-text-primary">
          {record.title}
        </p>
        {record.description ? (
          <p className="text-xs leading-relaxed text-text-secondary">
            {record.description}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(id)}
        aria-label="Dismiss notification"
        className="shrink-0 cursor-pointer rounded-md p-0.5 text-text-muted transition-colors duration-[var(--hl-duration-fast)] hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastRecord[]>([]);
  const counterRef = React.useRef(0);

  const dismiss = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = React.useCallback((options: ToastOptions) => {
    counterRef.current += 1;
    const record: ToastRecord = {
      id: `toast-${counterRef.current}`,
      title: options.title,
      description: options.description,
      variant: options.variant ?? "info",
      duration: options.duration ?? 5000,
    };
    setToasts((prev) => [...prev.slice(-3), record]);
  }, []);

  const value = React.useMemo<ToastContextValue>(
    () => ({ toast, dismiss }),
    [toast, dismiss]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-[80] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:items-end"
      >
        {toasts.map((record) => (
          <ToastCard key={record.id} record={record} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = React.useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}
