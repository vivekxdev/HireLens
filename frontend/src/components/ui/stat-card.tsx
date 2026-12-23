import * as React from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  subtext,
  icon,
  isLoading = false,
  className,
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon: React.ReactNode;
  isLoading?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5 shadow-[var(--shadow-card)] transition-[border-color,box-shadow] duration-[var(--hl-duration-base)] ease-[var(--hl-ease)] hover:border-border-strong",
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-text-secondary">{label}</p>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
          {icon}
        </div>
      </div>
      <div className="mt-3">
        {isLoading ? (
          <Skeleton className="h-8 w-20" />
        ) : (
          <p className="text-3xl font-bold tracking-[-0.025em] text-text-primary tabular-nums">
            {value}
          </p>
        )}
        {subtext ? (
          <p className="mt-1 text-xs text-text-secondary">{subtext}</p>
        ) : null}
      </div>
    </div>
  );
}
