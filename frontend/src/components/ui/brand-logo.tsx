import * as React from "react";
import { cn } from "@/lib/utils";

export function BrandLogo({
  tone = "dark",
  className,
  showTagline = false,
  collapsed = false,
}: {
  tone?: "dark" | "light";
  className?: string;
  showTagline?: boolean;
  collapsed?: boolean;
}) {
  const isLightText = tone === "light";
  return (
    <div className={cn("inline-flex items-center gap-2.5", className)}>
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] shadow-[var(--shadow-xs)]",
          isLightText
            ? "bg-brand-500 text-white ring-1 ring-white/20"
            : "bg-brand-600 text-white"
        )}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="11"
            cy="11"
            r="6.5"
            stroke="currentColor"
            strokeWidth="2.2"
          />
          <path
            d="M16 16L20.5 20.5"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M8.5 11.2L10.3 13L13.8 9.2"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      {collapsed ? (
        <span className="sr-only">HireLens</span>
      ) : (
        <span className="flex flex-col leading-none">
          <span
            className={cn(
              "text-base font-bold tracking-[-0.02em]",
              isLightText ? "text-white" : "text-text-primary"
            )}
          >
            HireLens
          </span>
          {showTagline ? (
            <span
              className={cn(
                "mt-0.5 text-[11px] font-medium",
                isLightText ? "text-slate-300" : "text-text-secondary"
              )}
            >
              Recruiter Workspace
            </span>
          ) : null}
        </span>
      )}
    </div>
  );
}
