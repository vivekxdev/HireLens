import * as React from "react";
import { Card, CardContent, CardHeader, Skeleton } from "@/components/ui";

/**
 * Shared App Router streaming fallback for protected workspace routes.
 * Mirrors the standard PageHeader + KPI row + card grid geometry to prevent
 * blank flashes or abrupt layout shifts during route transitions.
 */
export default function AppLoading() {
  return (
    <div
      className="space-y-6"
      role="status"
      aria-live="polite"
      aria-label="Loading page"
    >
      <span className="sr-only">Loading page...</span>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-52 max-w-full" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-24 rounded-[var(--radius-control)]" />
          <Skeleton className="h-9 w-28 rounded-[var(--radius-control)]" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Card key={index}>
            <CardContent className="space-y-3 p-5">
              <div className="flex items-center justify-between">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-8 w-8 rounded-[var(--radius-control)]" />
              </div>
              <Skeleton className="h-7 w-16" />
              <Skeleton className="h-3 w-36" />
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="space-y-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-3.5 w-64 max-w-full" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-12 w-full rounded-[var(--radius-control)]" />
          <Skeleton className="h-12 w-full rounded-[var(--radius-control)]" />
          <Skeleton className="h-12 w-full rounded-[var(--radius-control)]" />
        </CardContent>
      </Card>
    </div>
  );
}
