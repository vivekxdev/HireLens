import * as React from "react";
import { cn } from "@/lib/utils";

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, hasError = false, children, ...props }, ref) => {
    return (
      <select
        ref={ref}
        aria-invalid={hasError || props["aria-invalid"] || undefined}
        className={cn(
          "block h-10 w-full cursor-pointer rounded-[var(--radius-control)] border bg-surface px-3 text-sm text-text-primary shadow-[var(--shadow-xs)] transition-[border-color,box-shadow,background-color] duration-[var(--hl-duration-fast)] ease-[var(--hl-ease)] focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-surface-subtle disabled:text-text-secondary",
          hasError
            ? "border-danger-400 focus:border-danger-500 focus:ring-[var(--hl-ring-danger)]"
            : "border-border-subtle hover:border-border-strong focus:border-border-focus focus:ring-[var(--hl-ring-brand)]",
          className
        )}
        {...props}
      >
        {children}
      </select>
    );
  }
);

Select.displayName = "Select";
