import * as React from "react";
import { cn, getInitials } from "@/lib/utils";

export function Avatar({
  value,
  size = "md",
  className,
}: {
  value: string | null | undefined;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const sizes = {
    sm: "h-7 w-7 text-[11px]",
    md: "h-9 w-9 text-xs",
    lg: "h-11 w-11 text-sm",
  };
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-700 ring-1 ring-inset ring-brand-200",
        sizes[size],
        className
      )}
    >
      {getInitials(value)}
    </span>
  );
}
