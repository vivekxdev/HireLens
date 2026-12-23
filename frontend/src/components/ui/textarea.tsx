import * as React from "react";
import { cn } from "@/lib/utils";

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, hasError = false, rows = 4, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        rows={rows}
        aria-invalid={hasError || props["aria-invalid"] || undefined}
        className={cn(
          "block w-full rounded-[var(--radius-control)] border bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-text-primary shadow-[var(--shadow-xs)] transition-[border-color,box-shadow,background-color] duration-[var(--hl-duration-fast)] ease-[var(--hl-ease)] placeholder:text-text-muted focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-subtle disabled:text-text-secondary",
          hasError
            ? "border-danger-400 focus:border-danger-500 focus:ring-[var(--hl-ring-danger)]"
            : "border-border-subtle hover:border-border-strong focus:border-border-focus focus:ring-[var(--hl-ring-brand)]",
          className
        )}
        {...props}
      />
    );
  }
);

Textarea.displayName = "Textarea";
