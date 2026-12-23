import * as React from "react";
import {
  CheckCircle2,
  Eye,
  History,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";

const MATCH_SIGNALS = [
  { label: "Required skills", score: 92, barClassName: "bg-brand-600" },
  { label: "Relevant experience", score: 86, barClassName: "bg-brand-500" },
  {
    label: "Education & certifications",
    score: 74,
    barClassName: "bg-accent-500",
  },
];

const WORKFLOW_STEPS = [
  {
    label: "Sourced",
    detail: "Application received and resume parsed",
    state: "Recorded",
    stateClassName: "bg-success-50 text-success-700 ring-success-200",
    markerClassName: "bg-success-50 text-success-600 ring-success-200",
    completed: true,
  },
  {
    label: "Shortlisted",
    detail: "Recruiter review completed",
    state: "In progress",
    stateClassName: "bg-brand-50 text-brand-700 ring-brand-200",
    markerClassName: "bg-brand-50 text-brand-600 ring-brand-200",
    current: true,
  },
  {
    label: "Interview scheduled",
    detail: "Hiring team coordination",
    state: "Scheduled",
    stateClassName: "bg-surface-muted text-text-secondary ring-border-subtle",
    markerClassName: "bg-surface-muted text-text-muted ring-border-subtle",
  },
  {
    label: "Hiring decision",
    detail: "Final team review",
    state: "Pending",
    stateClassName: "bg-surface-muted text-text-secondary ring-border-subtle",
    markerClassName: "bg-surface-muted text-text-muted ring-border-subtle",
  },
];

export function ProductShowcase() {
  return (
    <div className="grid gap-4 sm:gap-5 lg:grid-cols-12">
      <article className="rounded-[var(--radius-card)] border border-white/10 bg-white/[0.06] p-4 shadow-[var(--shadow-popover)] backdrop-blur-sm sm:p-6 lg:col-span-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-200">
              Explainable match details
            </p>
            <h3 className="mt-1.5 text-lg font-semibold tracking-[-0.02em] text-white sm:text-xl">
              Every score shows its evidence
            </h3>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/80 ring-1 ring-inset ring-white/15">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Sample view
          </span>
        </div>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/70">
          Review weighted signals alongside the resume evidence behind them, so
          your team can see why a candidate is a strong fit.
        </p>

        <div className="mt-5 rounded-[var(--radius-card)] bg-surface p-4 text-text-primary shadow-[var(--shadow-dialog)] sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-100">
                MC
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-text-primary">
                  Maya Chen
                </p>
                <p className="truncate text-xs text-text-secondary">
                  Senior Product Designer · Sample candidate
                </p>
              </div>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-2xl font-bold tracking-[-0.03em] text-success-700 tabular-nums">
                94%
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
                Match
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-3.5">
            {MATCH_SIGNALS.map((signal) => (
              <div key={signal.label}>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-text-body">
                    {signal.label}
                  </span>
                  <span className="font-semibold text-text-primary tabular-nums">
                    {signal.score}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`${signal.label}: ${signal.score} out of 100`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={signal.score}
                  className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted"
                >
                  <div
                    className={cn(
                      "h-full rounded-full",
                      signal.barClassName
                    )}
                    style={{ width: `${signal.score}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 border-t border-border-subtle pt-3.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
              Evidence highlights
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-success-50 px-2.5 py-1 text-[11px] font-medium text-success-700 ring-1 ring-inset ring-success-200">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Design systems · Direct
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-success-50 px-2.5 py-1 text-[11px] font-medium text-success-700 ring-1 ring-inset ring-success-200">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                User research · Direct
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-brand-50 px-2.5 py-1 text-[11px] font-medium text-brand-700 ring-1 ring-inset ring-brand-200">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Prototyping · Inferred
              </span>
            </div>
          </div>
        </div>
      </article>

      <article className="rounded-[var(--radius-card)] border border-white/10 bg-white/[0.06] p-4 shadow-[var(--shadow-popover)] backdrop-blur-sm sm:p-6 lg:col-span-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-200">
              Recruiter workflow
            </p>
            <h3 className="mt-1.5 text-lg font-semibold tracking-[-0.02em] text-white sm:text-xl">
              From shortlist to decision
            </h3>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/80 ring-1 ring-inset ring-white/15">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Sample view
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-white/70">
          Keep every candidate&rsquo;s progress clear while your team stays in
          control of each hiring decision.
        </p>

        <div className="mt-5 rounded-[var(--radius-card)] bg-surface p-4 text-text-primary shadow-[var(--shadow-dialog)] sm:p-5">
          <ol className="relative space-y-4">
            {WORKFLOW_STEPS.map((step, index) => (
              <li key={step.label} className="relative flex items-start gap-3">
                {index < WORKFLOW_STEPS.length - 1 ? (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-4 left-3 top-6 w-px -translate-x-1/2 bg-border-subtle"
                  />
                ) : null}
                <span
                  className={cn(
                    "relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 ring-inset",
                    step.markerClassName
                  )}
                >
                  {step.completed ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        step.current ? "bg-brand-600" : "bg-border-strong"
                      )}
                      aria-hidden="true"
                    />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <p className="text-sm font-medium text-text-primary">
                      {step.label}
                    </p>
                    <span
                      className={cn(
                        "shrink-0 rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-medium ring-1 ring-inset",
                        step.stateClassName
                      )}
                    >
                      {step.state}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-text-secondary">
                    {step.detail}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-white/70">
          <History className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Workflow transitions are preserved in an immutable history, keeping
          decisions clear and reviewable.
        </p>
      </article>
    </div>
  );
}
