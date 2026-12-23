import * as React from "react";
import { Skeleton } from "@/components/ui";

export function AuthFormSkeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className="space-y-2">
        <Skeleton className="h-8 w-64 max-w-full" />
        <Skeleton className="h-4 w-full max-w-sm" />
      </div>
      <div className="space-y-4 rounded-[var(--radius-dialog)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)] sm:p-7">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-10 w-full rounded-[var(--radius-control)]" />
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-10 w-full rounded-[var(--radius-control)]" />
        <Skeleton className="h-11 w-full rounded-[var(--radius-control)]" />
      </div>
    </div>
  );
}
