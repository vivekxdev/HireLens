import * as React from "react";
import { cn } from "@/lib/utils";

export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: React.ReactNode;
  description?: React.ReactNode;
  hasError?: boolean;
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, label, description, hasError = false, id, ...props }, ref) => {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;

    const control = (
      <input
        ref={ref}
        id={inputId}
        type="checkbox"
        aria-invalid={hasError || props["aria-invalid"] || undefined}
        className={cn(
          "h-4 w-4 shrink-0 cursor-pointer rounded-[5px] border bg-surface accent-brand-600 transition-[border-color,box-shadow] duration-[var(--hl-duration-fast)] focus-visible:outline-none focus-visible:ring-4 disabled:cursor-not-allowed disabled:opacity-50",
          hasError
            ? "border-danger-400 focus-visible:ring-[var(--hl-ring-danger)]"
            : "border-border-strong focus-visible:ring-[var(--hl-ring-brand)]",
          className
        )}
        {...props}
      />
    );

    if (!label && !description) {
      return control;
    }

    return (
      <label
        htmlFor={inputId}
        className={cn(
          "inline-flex cursor-pointer items-start gap-2.5 select-none",
          props.disabled && "cursor-not-allowed opacity-60"
        )}
      >
        <span className="mt-0.5 flex items-center">{control}</span>
        <span className="min-w-0 space-y-0.5">
          {label ? (
            <span className="block text-sm font-medium leading-tight text-text-primary">
              {label}
            </span>
          ) : null}
          {description ? (
            <span className="block text-xs leading-relaxed text-text-secondary">
              {description}
            </span>
          ) : null}
        </span>
      </label>
    );
  }
);

Checkbox.displayName = "Checkbox";
