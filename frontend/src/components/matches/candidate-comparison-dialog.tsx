"use client";

import Link from "next/link";
import { Info, X } from "lucide-react";
import { Badge, buttonVariants, Dialog } from "@/components/ui";
import { MatchScoreIndicator } from "@/components/matches/match-score-indicator";
import { MatchStatusBadge } from "@/components/matches/match-status-badge";
import {
  CertificationsSummary,
  EducationSummary,
  ExperienceSummary,
} from "@/components/matches/signal-summaries";
import {
  formatAppliedWeight,
  formatCategoryScore,
  formatContribution,
  formatOptionalRatio,
  getCandidateProfileHref,
  getMatchDisplayName,
  getResumeHref,
  MATCH_SIGNAL_META,
  MATCH_SIGNAL_ORDER,
} from "@/lib/matches/labels";
import type { CandidateMatchRead } from "@/lib/types/api";

export function CandidateComparisonDialog({
  candidates,
  open,
  onClose,
  onRemove,
}: {
  candidates: CandidateMatchRead[];
  open: boolean;
  onClose: () => void;
  onRemove: (candidateId: string) => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title={`Compare candidates (${candidates.length})`}
      description="Side-by-side comparison using currently loaded matching results. Unavailable or unevaluated evidence is never shown as zero."
      footer={
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-xs text-text-secondary">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Decision support only — recruiters make all hiring decisions.
          </p>
        </div>
      }
    >
      {candidates.length < 2 ? (
        <p className="py-6 text-center text-sm text-text-secondary">
          Select at least 2 candidates on the current page to compare them side
          by side.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border-subtle shadow-[var(--shadow-card)]">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border-subtle bg-surface-subtle align-top">
                <th className="sticky left-0 z-10 w-44 bg-surface-subtle px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                  Metric
                </th>
                {candidates.map((candidate) => (
                  <th
                    key={candidate.candidate_id}
                    className="min-w-[200px] border-l border-border-subtle px-4 py-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-text-primary">
                          {getMatchDisplayName(candidate)}
                        </p>
                        <p className="mt-0.5 truncate font-normal text-text-secondary">
                          {candidate.email ?? "Email not extracted"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemove(candidate.candidate_id)}
                        aria-label={`Remove ${getMatchDisplayName(candidate)} from comparison`}
                        className="rounded-md p-1 text-text-muted transition-colors hover:bg-surface-muted hover:text-text-body"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70 bg-surface">
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 font-medium text-text-body">
                  Overall score
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3"
                  >
                    <MatchScoreIndicator
                      score={candidate.overall_score}
                      size="sm"
                      className="justify-start"
                    />
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 font-medium text-text-body">
                  Match status
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3"
                  >
                    <MatchStatusBadge status={candidate.match_status} />
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 font-medium text-text-body">
                  Required skill coverage
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3 font-semibold text-text-primary tabular-nums"
                  >
                    {formatOptionalRatio(candidate.required_skill_coverage)}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 font-medium text-text-body">
                  Evidence completeness
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3 font-semibold text-text-primary tabular-nums"
                  >
                    {formatOptionalRatio(candidate.evidence_completeness)}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 align-top font-medium text-text-body">
                  Matched required skills
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3 align-top"
                  >
                    {candidate.signals?.required_skills.status ===
                    "not_evaluated" ? (
                      <span className="text-text-secondary">Not evaluated</span>
                    ) : candidate.matched_required_skills.length === 0 ? (
                      <span className="text-text-muted">None</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {candidate.matched_required_skills.map((skill) => (
                          <Badge key={skill} variant="success">
                            {skill}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 align-top font-medium text-text-body">
                  Missing required skills
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3 align-top"
                  >
                    {candidate.signals?.required_skills.status ===
                    "not_evaluated" ? (
                      <span className="text-text-secondary">Not evaluated</span>
                    ) : candidate.missing_required_skills.length === 0 ? (
                      <span className="text-text-muted">None</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {candidate.missing_required_skills.map((skill) => (
                          <Badge key={skill} variant="danger">
                            {skill}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 align-top font-medium text-text-body">
                  Matched preferred skills
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3 align-top"
                  >
                    {candidate.signals?.preferred_skills.status ===
                    "not_evaluated" ? (
                      <span className="text-text-secondary">Not evaluated</span>
                    ) : candidate.matched_preferred_skills.length === 0 ? (
                      <span className="text-text-muted">None</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {candidate.matched_preferred_skills.map((skill) => (
                          <Badge key={skill} variant="neutral">
                            {skill}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </td>
                ))}
              </tr>

              {/* Per-signal raw score, applied weight, contribution */}
              {MATCH_SIGNAL_ORDER.map((signalKey) => (
                <tr key={signalKey} className="bg-surface-subtle/60">
                  <th className="sticky left-0 z-10 bg-surface-subtle px-4 py-3 align-top font-medium text-text-body">
                    {MATCH_SIGNAL_META[signalKey].label}
                    <span className="block text-[10px] font-normal text-text-muted">
                      Raw · Weight · Points
                    </span>
                  </th>
                  {candidates.map((candidate) => {
                    const signal = candidate.signals?.[signalKey];
                    if (!signal) {
                      return (
                        <td
                          key={candidate.candidate_id}
                          className="border-l border-border-subtle/70 px-4 py-3 text-text-secondary"
                        >
                          Not available
                        </td>
                      );
                    }
                    if (signal.status === "not_evaluated") {
                      return (
                        <td
                          key={candidate.candidate_id}
                          className="border-l border-border-subtle/70 px-4 py-3 text-text-secondary"
                        >
                          Not evaluated
                        </td>
                      );
                    }
                    return (
                      <td
                        key={candidate.candidate_id}
                        className="border-l border-border-subtle/70 px-4 py-3 tabular-nums"
                      >
                        <p className="font-semibold text-text-primary">
                          {formatCategoryScore(signal.score)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-text-secondary">
                          Weight {formatAppliedWeight(signal)} ·{" "}
                          <span className="font-medium text-brand-700">
                            {formatContribution(signal.contribution)}
                          </span>
                        </p>
                      </td>
                    );
                  })}
                </tr>
              ))}

              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 align-top font-medium text-text-body">
                  Experience
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3 align-top"
                  >
                    <ExperienceSummary
                      signal={candidate.signals?.relevant_experience ?? null}
                    />
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 align-top font-medium text-text-body">
                  Education
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3 align-top"
                  >
                    <EducationSummary
                      signal={candidate.signals?.education ?? null}
                    />
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 align-top font-medium text-text-body">
                  Certifications
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3 align-top"
                  >
                    <CertificationsSummary
                      signal={candidate.signals?.certifications ?? null}
                    />
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 font-medium text-text-body">
                  Evidence notes
                </th>
                {candidates.map((candidate) => (
                  <td
                    key={candidate.candidate_id}
                    className="border-l border-border-subtle/70 px-4 py-3 text-text-body"
                  >
                    {candidate.missing_or_insufficient_evidence.length === 0
                      ? "None flagged"
                      : `${candidate.missing_or_insufficient_evidence.length} ${
                          candidate.missing_or_insufficient_evidence.length === 1
                            ? "note"
                            : "notes"
                        }`}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="sticky left-0 z-10 bg-surface px-4 py-3 font-medium text-text-body">
                  Links
                </th>
                {candidates.map((candidate) => {
                  const profileHref = getCandidateProfileHref(
                    candidate.candidate_id
                  );
                  const resumeHref = getResumeHref(candidate.resume_id);
                  return (
                    <td
                      key={candidate.candidate_id}
                      className="border-l border-border-subtle/70 px-4 py-3"
                    >
                      <div className="flex flex-wrap gap-1.5">
                        {profileHref ? (
                          <Link
                            href={profileHref}
                            className={buttonVariants({
                              variant: "outline",
                              size: "sm",
                            })}
                          >
                            Profile
                          </Link>
                        ) : null}
                        {resumeHref ? (
                          <Link
                            href={resumeHref}
                            className={buttonVariants({
                              variant: "ghost",
                              size: "sm",
                            })}
                          >
                            Resume
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
