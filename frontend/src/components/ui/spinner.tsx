import * as React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function Spinner({
  className,
  label = "Loading",
}: {
  className?: string;
  label?: string;
}) {
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <Loader2
        className={cn("h-5 w-5 animate-spin text-brand-600", className)}
        aria-hidden="true"
      />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function FullPageLoader({
  label = "Loading your workspace...",
}: {
  label?: string;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-canvas px-4">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-text-secondary" role="status">
        {label}
      </p>
    </div>
  );
}
