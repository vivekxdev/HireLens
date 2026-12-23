"use client";

import Link from "next/link";
import { AlertTriangle, ExternalLink, FileText, Info, User } from "lucide-react";
import {
  Alert,
  Badge,
  buttonVariants,
  Dialog,
} from "@/components/ui";
import { MatchScoreIndicator } from "@/components/matches/match-score-indicator";
import { MatchStatusBadge } from "@/components/matches/match-status-badge";
import {
  CertificationsSummary,
  EducationSummary,
  ExperienceSummary,
} from "@/components/matches/signal-summaries";
import {
  MatchedSkillEvidenceList,
  MissingSkillEvidenceList,
} from "@/components/matches/skill-evidence";
import { ScoreBreakdownPanel } from "@/components/matches/weights-summary";
import { CandidateWorkflowPanel } from "@/components/workflow/candidate-workflow-panel";
import {
  formatCategoryScore,
  formatOptionalRatio,
  getCandidateProfileHref,
  getMatchDisplayName,
  getResumeHref,
  getUnavailableMatchExplanation,
} from "@/lib/matches/labels";
import type { CandidateMatchRead } from "@/lib/types/api";

export function MatchDetailDialog({
  jobId,
  jobTitle,
  match,
  open,
  onClose,
  onWorkflowChanged,
}: {
  jobId?: string;
  jobTitle?: string;
  match: CandidateMatchRead | null;
  open: boolean;
  onClose: () => void;
  onWorkflowChanged?: () => void;
}) {
  if (!match) return null;

  const displayName = getMatchDisplayName(match);
  const profileHref = getCandidateProfileHref(match.candidate_id);
  const resumeHref = getResumeHref(match.resume_id);
  const signals = match.signals;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title={displayName}
      description={
        <span>
          {match.email ?? "Email not extracted"} · Explainable match evaluation
        </span>
      }
      footer={
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-xs text-text-secondary">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Decision support only — recruiters make all hiring decisions.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {profileHref ? (
              <Link
                href={profileHref}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                Candidate profile
                <ExternalLink className="h-3 w-3 opacity-60" aria-hidden="true" />
              </Link>
            ) : null}
            {resumeHref ? (
              <Link
                href={resumeHref}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                View resume
                <ExternalLink className="h-3 w-3 opacity-60" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Summary strip */}
        <div className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border-subtle bg-surface-subtle/70 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <MatchScoreIndicator score={match.overall_score} size="md" />
            <div className="space-y-1.5">
              <MatchStatusBadge status={match.match_status} />
              <p className="text-xs text-text-body">
                {signals
                  ? "Weighted across evaluated signals returned by the matching engine."
                  : getUnavailableMatchExplanation(match)}
              </p>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-3 sm:shrink-0">
            <div className="rounded-[var(--radius-control)] border border-border-subtle bg-surface px-3 py-2">
              <dt className="text-[11px] font-medium text-text-secondary">
                Required skill coverage
              </dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                {formatOptionalRatio(
                  match.required_skill_coverage,
                  "Not available"
                )}
              </dd>
            </div>
            <div className="rounded-[var(--radius-control)] border border-border-subtle bg-surface px-3 py-2">
              <dt className="text-[11px] font-medium text-text-secondary">
                Evidence completeness
              </dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                {formatOptionalRatio(
                  match.evidence_completeness,
                  "Not available"
                )}
              </dd>
            </div>
          </dl>
        </div>

        {/* Missing or insufficient evidence notes */}
        {match.missing_or_insufficient_evidence.length > 0 ? (
          <Alert variant="warning" title="Incomplete or missing evidence notes">
            <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
              {match.missing_or_insufficient_evidence.map((note, index) => (
                <li key={`${index}-${note.slice(0, 24)}`}>{note}</li>
              ))}
            </ul>
          </Alert>
        ) : null}

        {!signals ? (
          <div className="rounded-[var(--radius-card)] border border-dashed border-border-strong bg-surface-subtle p-6 text-center">
            <AlertTriangle
              className="mx-auto mb-2 h-5 w-5 text-warning-600"
              aria-hidden="true"
            />
            <p className="text-sm font-semibold text-text-primary">
              Detailed signal breakdown unavailable
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              {getUnavailableMatchExplanation(match)}
            </p>
          </div>
        ) : (
          <>
            <ScoreBreakdownPanel
              signals={signals}
              overallScore={match.overall_score}
            />

            {/* Required skills evidence */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-text-primary">
                  Required skills evidence
                </h3>
                <div className="flex items-center gap-2 text-xs text-text-body">
                  <Badge variant="neutral">
                    Raw score: {formatCategoryScore(signals.required_skills.score)}
                  </Badge>
                  <Badge variant="neutral">
                    Weight matched: {signals.required_skills.matched_weight} /{" "}
                    {signals.required_skills.total_weight}
                  </Badge>
                </div>
              </div>

              {signals.required_skills.status === "not_evaluated" ? (
                <p className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle px-4 py-3 text-xs text-text-body">
                  {signals.required_skills.explanation}
                </p>
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-success-700">
                      Matched ({signals.required_skills.matched_skills.length})
                    </h4>
                    <MatchedSkillEvidenceList
                      skills={signals.required_skills.matched_skills}
                    />
                  </div>
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-danger-700">
                      Missing ({signals.required_skills.missing_skills.length})
                    </h4>
                    <MissingSkillEvidenceList
                      skills={signals.required_skills.missing_skills}
                    />
                  </div>
                </div>
              )}
            </section>

            {/* Preferred skills evidence */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-text-primary">
                  Preferred skills evidence
                </h3>
                <div className="flex items-center gap-2 text-xs text-text-body">
                  <Badge variant="neutral">
                    Raw score: {formatCategoryScore(signals.preferred_skills.score)}
                  </Badge>
                  <Badge variant="neutral">
                    Weight matched: {signals.preferred_skills.matched_weight} /{" "}
                    {signals.preferred_skills.total_weight}
                  </Badge>
                </div>
              </div>

              {signals.preferred_skills.status === "not_evaluated" ? (
                <p className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle px-4 py-3 text-xs text-text-body">
                  {signals.preferred_skills.explanation}
                </p>
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-success-700">
                      Matched ({signals.preferred_skills.matched_skills.length})
                    </h4>
                    <MatchedSkillEvidenceList
                      skills={signals.preferred_skills.matched_skills}
                    />
                  </div>
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-danger-700">
                      Missing ({signals.preferred_skills.missing_skills.length})
                    </h4>
                    <MissingSkillEvidenceList
                      skills={signals.preferred_skills.missing_skills}
                    />
                  </div>
                </div>
              )}
            </section>

            {/* Experience, Education, Certifications */}
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-text-primary">
                Experience, education &amp; certifications
              </h3>
              <div className="grid gap-4 md:grid-cols-3">
                <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface p-4">
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    Relevant experience
                  </h4>
                  <ExperienceSummary signal={signals.relevant_experience} />
                </div>
                <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface p-4">
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    Education
                  </h4>
                  <EducationSummary signal={signals.education} />
                </div>
                <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface p-4">
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    Certifications
                  </h4>
                  <CertificationsSummary signal={signals.certifications} />
                </div>
              </div>
            </section>
          </>
        )}

        {jobId ? (
          <section className="space-y-3 border-t border-border-subtle pt-5">
            <h3 className="text-sm font-semibold text-text-primary">
              Recruiter workflow
            </h3>
            <CandidateWorkflowPanel
              jobId={jobId}
              jobTitle={jobTitle}
              candidateId={match.candidate_id}
              candidateName={displayName}
              compact
              onWorkflowChanged={onWorkflowChanged}
            />
          </section>
        ) : null}
      </div>
    </Dialog>
  );
}
