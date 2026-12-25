import * as React from "react";
import { Skeleton } from "@/components/ui";

export function AuthFormSkeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className="flex flex-col items-center space-y-2.5 text-center">
        <Skeleton className="h-7 w-48 max-w-full" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-full rounded-[var(--radius-control)]" />
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-10 w-full rounded-[var(--radius-control)]" />
        </div>
        <Skeleton className="h-11 w-full rounded-[var(--radius-control)]" />
      </div>
    </div>
  );
}
