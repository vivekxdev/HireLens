import * as React from "react";
import {
  BarChart3,
  Briefcase,
  CheckCircle2,
  LayoutDashboard,
  Lock,
  Search,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/utils";

interface PreviewCandidate {
  initials: string;
  name: string;
  meta: string;
  score: number;
  badgeVariant: "brand" | "success";
  skills: string[];
  evidence: string;
}

const PREVIEW_CANDIDATES: PreviewCandidate[] = [
  {
    initials: "MC",
    name: "Maya Chen",
    meta: "Product design · 8 yrs",
    score: 94,
    badgeVariant: "success",
    skills: ["Design systems", "User research"],
    evidence: "6 of 6 required skills evidenced",
  },
  {
    initials: "DO",
    name: "Daniel Okafor",
    meta: "Product design · 6 yrs",
    score: 89,
    badgeVariant: "success",
    skills: ["Prototyping", "Accessibility"],
    evidence: "5 of 6 required skills evidenced",
  },
  {
    initials: "PN",
    name: "Priya Nair",
    meta: "UX design · 7 yrs",
    score: 84,
    badgeVariant: "brand",
    skills: ["Figma", "Design systems"],
    evidence: "4 of 6 required skills evidenced",
  },
];

const SIDEBAR_ICONS = [LayoutDashboard, Briefcase, Users, BarChart3];

export function ProductPreview({ className }: { className?: string }) {
  return (
    <div className={cn("relative", className)}>
      <div
        aria-hidden="true"
        className="absolute -inset-3 rounded-[2rem] bg-gradient-to-br from-brand-200/70 via-accent-100/60 to-info-50 blur-2xl"
      />

      <div className="relative z-10 overflow-hidden rounded-[var(--radius-dialog)] border border-border-subtle bg-surface shadow-[var(--shadow-dialog)]">
        <div
          role="img"
          aria-label="Illustrative HireLens product preview showing ranked candidates for a Senior Product Designer role with evidence-backed match scores."
        >
          <div aria-hidden="true">
            <div className="flex h-10 items-center gap-2 border-b border-border-subtle bg-surface-subtle px-3 sm:px-4">
              <div className="flex shrink-0 gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
                <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
                <span className="h-2.5 w-2.5 rounded-full bg-border-strong" />
              </div>
              <div className="mx-auto flex min-w-0 max-w-[15rem] flex-1 items-center justify-center gap-1.5 truncate rounded-[var(--radius-control)] border border-border-subtle bg-surface px-2.5 py-1 text-[10px] font-medium text-text-secondary sm:max-w-xs">
                <Lock className="h-3 w-3 shrink-0" />
                <span className="truncate">app.hirelens / matches</span>
              </div>
              <span className="hidden shrink-0 rounded-[var(--radius-pill)] bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700 ring-1 ring-inset ring-brand-200 sm:inline-flex">
                Preview
              </span>
            </div>

            <div className="flex">
              <aside className="hidden w-12 shrink-0 flex-col items-center gap-1.5 border-r border-border-subtle bg-surface px-1.5 py-3 sm:flex">
                <span className="mb-1 flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] bg-brand-600 text-white shadow-[var(--shadow-xs)]">
                  <Search className="h-3.5 w-3.5" />
                </span>
                {SIDEBAR_ICONS.map((Icon, index) => (
                  <span
                    key={index}
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)]",
                      index === 1
                        ? "bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100"
                        : "text-text-muted"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                ))}
              </aside>

              <div className="min-w-0 flex-1 bg-canvas p-3 sm:p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-brand-600">
                      Job matches
                    </p>
                    <p className="mt-0.5 truncate text-sm font-semibold tracking-[-0.015em] text-text-primary sm:text-base">
                      Senior Product Designer
                    </p>
                    <p className="mt-0.5 text-[10px] text-text-secondary sm:text-[11px]">
                      Sample role · 12 candidates evaluated
                    </p>
                  </div>
                  <Badge variant="success" size="sm" dot>
                    Open role
                  </Badge>
                </div>

                <div className="mt-3 space-y-2.5">
                  {PREVIEW_CANDIDATES.map((candidate) => (
                    <div
                      key={candidate.name}
                      className="rounded-[var(--radius-control)] border border-border-subtle bg-surface p-2.5 shadow-[var(--shadow-xs)] sm:p-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-semibold text-brand-700 ring-1 ring-inset ring-brand-100">
                            {candidate.initials}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-text-primary sm:text-sm">
                              {candidate.name}
                            </p>
                            <p className="truncate text-[10px] text-text-secondary sm:text-[11px]">
                              {candidate.meta}
                            </p>
                          </div>
                        </div>
                        <Badge
                          variant={candidate.badgeVariant}
                          size="sm"
                          dot
                          className="shrink-0 tabular-nums"
                        >
                          {candidate.score}% match
                        </Badge>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {candidate.skills.map((skill, index) => (
                          <span
                            key={skill}
                            className={cn(
                              "rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset",
                              index === 0
                                ? "bg-brand-50 text-brand-700 ring-brand-100"
                                : "bg-surface-muted text-text-body ring-border-subtle"
                            )}
                          >
                            {skill}
                          </span>
                        ))}
                      </div>

                      <p className="mt-2 flex items-center gap-1.5 text-[10px] text-text-secondary sm:text-[11px]">
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-success-600" />
                        <span className="truncate">{candidate.evidence}</span>
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-dashed border-border-strong/70 bg-surface px-3 py-2 text-[10px] text-text-secondary">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-success-600" />
                    <span className="truncate">
                      Every score links to resume evidence
                    </span>
                  </span>
                  <span className="hidden shrink-0 font-medium text-brand-600 sm:inline">
                    Human review required
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="absolute -bottom-5 -left-4 z-20 hidden w-60 rounded-[var(--radius-card)] border border-border-subtle bg-surface/95 p-4 shadow-[var(--shadow-dialog)] backdrop-blur lg:block xl:-left-7 xl:w-64"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-success-50 text-success-600 ring-1 ring-inset ring-success-200">
            <CheckCircle2 className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-text-primary">
              Evidence traced
            </p>
            <p className="text-[10px] text-text-secondary">
              Required skill · Direct evidence
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-text-body">
          &ldquo;Design systems&rdquo; matched from 8 years of product design
          experience.
        </p>
        <div className="mt-3 flex items-center gap-1.5 text-[10px] font-medium text-success-700">
          <span className="h-1.5 w-1.5 rounded-full bg-success-600" />
          Human review required
        </div>
      </div>
    </div>
  );
}
