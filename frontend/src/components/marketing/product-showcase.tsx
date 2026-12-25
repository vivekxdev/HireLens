"use client";

import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Briefcase,
  CheckCircle2,
  FileText,
  GitPullRequest,
  GraduationCap,
  History,
  Lock,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { BorderBeam } from "@/components/magicui/border-beam";
import { Badge } from "@/components/ui";
import { cn } from "@/lib/utils";

type ShowcaseTabId = "matching" | "screening" | "workflow";

interface SampleCandidate {
  id: string;
  initials: string;
  name: string;
  role: string;
  experience: string;
  location: string;
  score: number;
  status: string;
  badgeVariant: "success" | "brand";
  signals: ReadonlyArray<{ label: string; score: number; weight: string }>;
  evidence: ReadonlyArray<{ label: string; type: "Direct" | "Inferred" }>;
  summary: string;
}

const SAMPLE_CANDIDATES: ReadonlyArray<SampleCandidate> = [
  {
    id: "maya",
    initials: "MC",
    name: "Maya Chen",
    role: "Senior Product Designer",
    experience: "8 yrs experience",
    location: "San Francisco",
    score: 94,
    status: "Shortlisted",
    badgeVariant: "success",
    signals: [
      { label: "Required skills", score: 92, weight: "40% weight" },
      { label: "Relevant experience", score: 86, weight: "30% weight" },
      { label: "Education & certifications", score: 74, weight: "15% weight" },
    ],
    evidence: [
      { label: "Design systems", type: "Direct" },
      { label: "User research", type: "Direct" },
      { label: "Prototyping", type: "Inferred" },
    ],
    summary:
      "6 of 6 required skills evidenced across three product design roles.",
  },
  {
    id: "daniel",
    initials: "DO",
    name: "Daniel Okafor",
    role: "Product Designer",
    experience: "6 yrs experience",
    location: "London",
    score: 88,
    status: "Reviewed",
    badgeVariant: "success",
    signals: [
      { label: "Required skills", score: 84, weight: "40% weight" },
      { label: "Relevant experience", score: 80, weight: "30% weight" },
      { label: "Education & certifications", score: 70, weight: "15% weight" },
    ],
    evidence: [
      { label: "Accessibility", type: "Direct" },
      { label: "Figma", type: "Direct" },
      { label: "Design systems", type: "Inferred" },
    ],
    summary:
      "5 of 6 required skills evidenced; strong B2B workflow portfolio.",
  },
  {
    id: "priya",
    initials: "PN",
    name: "Priya Nair",
    role: "UX Designer",
    experience: "7 yrs experience",
    location: "Toronto",
    score: 82,
    status: "New",
    badgeVariant: "brand",
    signals: [
      { label: "Required skills", score: 78, weight: "40% weight" },
      { label: "Relevant experience", score: 76, weight: "30% weight" },
      { label: "Education & certifications", score: 82, weight: "15% weight" },
    ],
    evidence: [
      { label: "User research", type: "Direct" },
      { label: "Interaction design", type: "Direct" },
      { label: "Design ops", type: "Inferred" },
    ],
    summary:
      "4 of 6 required skills evidenced; strong academic HCI background.",
  },
];

const SHOWCASE_TABS: ReadonlyArray<{
  id: ShowcaseTabId;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  route: string;
}> = [
  {
    id: "matching",
    label: "AI match explanation",
    shortLabel: "Match",
    icon: Sparkles,
    route: "app.hirelens / jobs / matches",
  },
  {
    id: "screening",
    label: "Resume screening",
    shortLabel: "Screening",
    icon: FileText,
    route: "app.hirelens / candidates / profile",
  },
  {
    id: "workflow",
    label: "Recruiter workflow",
    shortLabel: "Workflow",
    icon: GitPullRequest,
    route: "app.hirelens / workflow / history",
  },
];

const WORKFLOW_TIMELINE = [
  {
    title: "Application received",
    actor: "PDF uploaded & parsed into structured profile",
    badge: "Completed",
    badgeVariant: "success" as const,
    time: "Step 1",
    completed: true,
  },
  {
    title: "Shortlisted for review",
    actor: "Explicit recruiter decision · Evidence attached",
    badge: "Current stage",
    badgeVariant: "brand" as const,
    time: "Step 2",
    current: true,
  },
  {
    title: "Panel interview scheduled",
    actor: "Calendar invite & evaluation rubric linked",
    badge: "Upcoming",
    badgeVariant: "neutral" as const,
    time: "Step 3",
  },
  {
    title: "Final hiring decision",
    actor: "Recorded by hiring team with rationale notes",
    badge: "Pending",
    badgeVariant: "neutral" as const,
    time: "Step 4",
  },
];

export function ProductShowcase() {
  const [activeTab, setActiveTab] = React.useState<ShowcaseTabId>("matching");
  const [selectedCandidateId, setSelectedCandidateId] =
    React.useState<string>("maya");

  const activeTabMeta =
    SHOWCASE_TABS.find((tab) => tab.id === activeTab) ?? SHOWCASE_TABS[0];
  const selectedCandidate =
    SAMPLE_CANDIDATES.find((c) => c.id === selectedCandidateId) ??
    SAMPLE_CANDIDATES[0];

  return (
    <div className="mx-auto w-full max-w-5xl">
      {/* Segmented pill switcher */}
      <div className="mb-5 flex justify-center">
        <div
          role="tablist"
          aria-label="Product showcase views"
          className="inline-flex max-w-full flex-nowrap items-center gap-1 rounded-[var(--radius-pill)] border border-border-subtle bg-surface p-1 shadow-[var(--shadow-xs)]"
        >
          {SHOWCASE_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                id={`showcase-tab-${tab.id}`}
                aria-selected={isActive}
                aria-controls={`showcase-panel-${tab.id}`}
                aria-label={tab.label}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-pill)] px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)] sm:px-3.5 sm:text-[13px]",
                  isActive
                    ? "text-text-primary"
                    : "text-text-secondary hover:text-text-primary"
                )}
              >
                {isActive ? (
                  <motion.span
                    layoutId="showcase-active-tab"
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                    className="absolute inset-0 rounded-[var(--radius-pill)] bg-surface-muted ring-1 ring-inset ring-border-subtle"
                  />
                ) : null}
                <Icon
                  className={cn(
                    "relative z-10 h-3.5 w-3.5",
                    isActive ? "text-brand-600" : "text-text-muted"
                  )}
                  aria-hidden="true"
                />
                <span className="relative z-10 whitespace-nowrap sm:hidden">
                  {tab.shortLabel}
                </span>
                <span className="relative z-10 hidden whitespace-nowrap sm:inline">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* App frame with restrained BorderBeam */}
      <div className="relative overflow-hidden rounded-[var(--radius-dialog)] border border-border-subtle bg-surface shadow-[var(--shadow-dialog)]">
        <BorderBeam size={240} duration={14} borderWidth={1.5} />

        {/* Browser chrome bar */}
        <div className="flex h-11 items-center justify-between gap-3 border-b border-border-subtle bg-surface-subtle/90 px-4">
          <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300/80" />
          </div>

          <div className="flex min-w-0 max-w-xs flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-border-subtle bg-surface px-3 py-1 text-[11px] font-medium text-text-secondary">
            <Lock className="h-3 w-3 shrink-0 text-text-muted" aria-hidden="true" />
            <span className="truncate font-mono text-[10px]">
              {activeTabMeta.route}
            </span>
          </div>

          <span className="hidden shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] border border-border-subtle bg-surface px-2.5 py-0.5 text-[10px] font-medium text-text-secondary sm:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-600" aria-hidden="true" />
            Sample view
          </span>
        </div>

        {/* Interactive panel area */}
        <div className="min-h-[340px] bg-canvas/70 p-4 sm:p-6">
          <AnimatePresence mode="wait">
            {activeTab === "matching" ? (
              <motion.div
                key="matching"
                role="tabpanel"
                id="showcase-panel-matching"
                aria-labelledby="showcase-tab-matching"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="grid gap-4 lg:grid-cols-12"
              >
                {/* Left list: ranked candidates */}
                <div className="flex flex-col gap-2 lg:col-span-5">
                  <div className="mb-1 flex items-center justify-between px-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted">
                      Senior Product Designer
                    </p>
                    <span className="text-[11px] text-text-secondary">
                      Illustrative ranking
                    </span>
                  </div>

                  {SAMPLE_CANDIDATES.map((candidate) => {
                    const isSelected = candidate.id === selectedCandidate.id;
                    return (
                      <button
                        key={candidate.id}
                        type="button"
                        onClick={() => setSelectedCandidateId(candidate.id)}
                        className={cn(
                          "flex w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--radius-card)] border p-3 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]",
                          isSelected
                            ? "border-brand-300 bg-surface shadow-[var(--shadow-card)] ring-1 ring-brand-100"
                            : "border-border-subtle bg-surface/70 hover:border-border-strong hover:bg-surface"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={cn(
                              "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ring-1 ring-inset",
                              isSelected
                                ? "bg-brand-600 text-white ring-brand-700"
                                : "bg-surface-muted text-text-body ring-border-subtle"
                            )}
                          >
                            {candidate.initials}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-text-primary">
                              {candidate.name}
                            </p>
                            <p className="truncate text-xs text-text-secondary">
                              {candidate.experience} · {candidate.location}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <p
                            className={cn(
                              "text-base font-bold tracking-[-0.02em] tabular-nums",
                              isSelected
                                ? "text-brand-600"
                                : "text-text-primary"
                            )}
                          >
                            {candidate.score}%
                          </p>
                          <p className="text-[10px] text-text-muted">
                            {candidate.status}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Right panel: score explanation */}
                <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface p-4 shadow-[var(--shadow-xs)] sm:p-5 lg:col-span-7">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold tracking-[-0.015em] text-text-primary">
                          {selectedCandidate.name}
                        </h3>
                        <Badge
                          variant={selectedCandidate.badgeVariant}
                          size="sm"
                        >
                          {selectedCandidate.status}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-text-secondary">
                        {selectedCandidate.summary}
                      </p>
                    </div>
                    <div className="flex items-baseline gap-2 sm:block sm:text-right">
                      <p className="text-2xl font-bold tracking-[-0.03em] text-text-primary tabular-nums">
                        {selectedCandidate.score}%
                      </p>
                      <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-text-muted">
                        Match score
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-3.5">
                    {selectedCandidate.signals.map((signal) => (
                      <div key={signal.label}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-text-body">
                            {signal.label}
                            <span className="ml-1.5 font-normal text-text-muted">
                              ({signal.weight})
                            </span>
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
                          <motion.div
                            key={`${selectedCandidate.id}-${signal.label}`}
                            initial={{ width: 0 }}
                            animate={{ width: `${signal.score}%` }}
                            transition={{
                              duration: 0.45,
                              ease: [0.22, 1, 0.36, 1],
                            }}
                            className="h-full rounded-full bg-brand-600"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle pt-4">
                    <div className="flex flex-wrap gap-1.5">
                      {selectedCandidate.evidence.map((item) => (
                        <span
                          key={item.label}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-[var(--radius-pill)] px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset",
                            item.type === "Direct"
                              ? "bg-success-50 text-success-700 ring-success-200"
                              : "bg-brand-50 text-brand-700 ring-brand-200"
                          )}
                        >
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          {item.label} · {item.type}
                        </span>
                      ))}
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-text-secondary">
                      <ShieldCheck
                        className="h-3.5 w-3.5 text-brand-600"
                        aria-hidden="true"
                      />
                      Recruiter decides
                    </span>
                  </div>
                </div>
              </motion.div>
            ) : null}

            {activeTab === "screening" ? (
              <motion.div
                key="screening"
                role="tabpanel"
                id="showcase-panel-screening"
                aria-labelledby="showcase-tab-screening"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="grid gap-4 lg:grid-cols-12"
              >
                <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5 shadow-[var(--shadow-xs)] lg:col-span-5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-control)] bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
                      <FileText className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-text-primary">
                        maya_chen_resume.pdf
                      </p>
                      <p className="text-xs text-text-secondary">
                        Sample uploaded document
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 space-y-3 border-t border-border-subtle pt-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-text-secondary">Extraction status</span>
                      <Badge variant="success" size="sm" dot>
                        Extracted
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-text-secondary">Skills detected</span>
                      <span className="font-semibold text-text-primary tabular-nums">
                        6 structured skills
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-text-secondary">Work history</span>
                      <span className="font-semibold text-text-primary tabular-nums">
                        3 roles · 8 yrs
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-text-secondary">Education</span>
                      <span className="font-semibold text-text-primary">
                        M.S. Human-Computer Interaction
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-4 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5 shadow-[var(--shadow-xs)] lg:col-span-7">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-text-muted">
                      Structured skills
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {[
                        "Design systems",
                        "User research",
                        "Figma",
                        "Prototyping",
                        "Accessibility",
                        "Design ops",
                      ].map((skill) => (
                        <span
                          key={skill}
                          className="rounded-[var(--radius-pill)] border border-border-subtle bg-surface-subtle px-2.5 py-1 text-xs font-medium text-text-body"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-3 border-t border-border-subtle pt-4 sm:grid-cols-2">
                    <div className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle/60 p-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                        <Briefcase className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                        Experience summary
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
                        Led multi-product design systems and usability research
                        for B2B SaaS workflows.
                      </p>
                    </div>
                    <div className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle/60 p-3">
                      <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                        <GraduationCap className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                        Education & credentials
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
                        M.S. HCI · Verified coursework in research methods and
                        accessible interface design.
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            ) : null}

            {activeTab === "workflow" ? (
              <motion.div
                key="workflow"
                role="tabpanel"
                id="showcase-panel-workflow"
                aria-labelledby="showcase-tab-workflow"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5 shadow-[var(--shadow-xs)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
                      <UserCheck className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-text-primary">
                        Candidate decision timeline
                      </p>
                      <p className="text-xs text-text-secondary">
                        Maya Chen · Senior Product Designer (sample view)
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-surface-muted px-2.5 py-1 text-[11px] font-medium text-text-secondary">
                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                    Immutable audit history
                  </span>
                </div>

                <ol className="mt-5 space-y-4">
                  {WORKFLOW_TIMELINE.map((item, index) => (
                    <li
                      key={item.title}
                      className="relative flex items-start gap-3.5"
                    >
                      {index < WORKFLOW_TIMELINE.length - 1 ? (
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-4 left-3 top-6 w-px bg-border-subtle"
                        />
                      ) : null}
                      <span
                        className={cn(
                          "relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1 ring-inset",
                          item.completed
                            ? "bg-success-50 text-success-600 ring-success-200"
                            : item.current
                              ? "bg-brand-50 text-brand-600 ring-brand-200"
                              : "bg-surface-muted text-text-muted ring-border-subtle"
                        )}
                      >
                        {item.completed ? (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              item.current ? "bg-brand-600" : "bg-border-strong"
                            )}
                          />
                        )}
                      </span>
                      <div className="flex flex-1 flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-text-primary">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-xs text-text-secondary">
                            {item.actor}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-medium text-text-muted tabular-nums">
                            {item.time}
                          </span>
                          <Badge variant={item.badgeVariant} size="sm">
                            {item.badge}
                          </Badge>
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      <p className="mt-3 text-center text-xs text-text-muted">
        Illustrative product preview with sample data — AI supports evaluation,
        recruiters make every hiring decision.
      </p>
    </div>
  );
}
