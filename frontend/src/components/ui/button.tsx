import * as React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-brand-600 text-white shadow-[var(--shadow-xs)] hover:bg-brand-700 active:bg-brand-800 focus-visible:ring-[var(--hl-ring-brand)] disabled:bg-brand-400 disabled:opacity-80",
  secondary:
    "bg-text-primary text-white shadow-[var(--shadow-xs)] hover:bg-slate-800 active:bg-slate-950 focus-visible:ring-[var(--hl-ring-neutral)] disabled:bg-slate-400 disabled:opacity-80",
  outline:
    "border border-border-subtle bg-surface text-text-body shadow-[var(--shadow-xs)] hover:border-border-strong hover:bg-surface-subtle hover:text-text-primary active:bg-surface-muted focus-visible:ring-[var(--hl-ring-brand)] disabled:border-border-subtle disabled:bg-surface-subtle disabled:text-text-muted",
  ghost:
    "bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary active:bg-slate-200/70 focus-visible:ring-[var(--hl-ring-brand)] disabled:text-text-muted disabled:hover:bg-transparent",
  danger:
    "bg-danger-600 text-white shadow-[var(--shadow-xs)] hover:bg-danger-700 active:bg-danger-800 focus-visible:ring-[var(--hl-ring-danger)] disabled:bg-danger-400 disabled:opacity-80",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs gap-1.5 rounded-[var(--radius-control)]",
  md: "h-10 px-4 text-sm gap-2 rounded-[var(--radius-control)]",
  lg: "h-11 px-5 text-sm gap-2 rounded-[var(--radius-control)]",
  icon: "h-9 w-9 rounded-[var(--radius-control)] p-0",
};

export function buttonVariants({
  variant = "primary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  return cn(
    "inline-flex shrink-0 cursor-pointer items-center justify-center font-medium tracking-[-0.01em] transition-[background-color,border-color,color,box-shadow] duration-[var(--hl-duration-fast)] ease-[var(--hl-ease)] focus-visible:outline-none focus-visible:ring-4 disabled:cursor-not-allowed",
    variantClasses[variant],
    sizeClasses[size],
    className
  );
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "primary",
      size = "md",
      isLoading = false,
      disabled,
      leftIcon,
      rightIcon,
      type = "button",
      children,
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        className={buttonVariants({ variant, size, className })}
        {...props}
      >
        {isLoading ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          leftIcon
        )}
        {children}
        {!isLoading && rightIcon}
      </button>
    );
  }
);

Button.displayName = "Button";
