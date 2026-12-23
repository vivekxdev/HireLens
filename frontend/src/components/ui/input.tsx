import * as React from "react";
import { cn } from "@/lib/utils";

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, hasError = false, type = "text", ...props }, ref) => {
    return (
      <input
        ref={ref}
        type={type}
        aria-invalid={hasError || props["aria-invalid"] || undefined}
        className={cn(
          "block h-10 w-full rounded-[var(--radius-control)] border bg-surface px-3.5 text-sm text-text-primary shadow-[var(--shadow-xs)] transition-[border-color,box-shadow,background-color] duration-[var(--hl-duration-fast)] ease-[var(--hl-ease)] placeholder:text-text-muted focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-subtle disabled:text-text-secondary",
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

Input.displayName = "Input";
