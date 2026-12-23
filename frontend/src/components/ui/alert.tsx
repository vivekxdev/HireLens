import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type AlertVariant = "info" | "success" | "warning" | "danger";

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  title?: string;
  onDismiss?: () => void;
}

const alertStyles: Record<
  AlertVariant,
  {
    container: string;
    icon: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  info: {
    container: "border-info-200 bg-info-50 text-info-900",
    icon: "text-info-600",
    Icon: Info,
  },
  success: {
    container: "border-success-200 bg-success-50 text-success-900",
    icon: "text-success-600",
    Icon: CheckCircle2,
  },
  warning: {
    container: "border-warning-200 bg-warning-50 text-warning-900",
    icon: "text-warning-600",
    Icon: AlertTriangle,
  },
  danger: {
    container: "border-danger-200 bg-danger-50 text-danger-900",
    icon: "text-danger-600",
    Icon: AlertCircle,
  },
};

export function Alert({
  className,
  variant = "info",
  title,
  onDismiss,
  children,
  ...props
}: AlertProps) {
  const { container, icon, Icon } = alertStyles[variant];
  return (
    <div
      role={variant === "danger" || variant === "warning" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-[var(--radius-control)] border px-4 py-3 text-sm",
        container,
        className
      )}
      {...props}
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", icon)} aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5">
        {title ? <p className="font-semibold tracking-[-0.01em]">{title}</p> : null}
        <div className="text-sm leading-relaxed opacity-95">{children}</div>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="shrink-0 cursor-pointer rounded-md p-0.5 opacity-60 transition-opacity duration-[var(--hl-duration-fast)] hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
