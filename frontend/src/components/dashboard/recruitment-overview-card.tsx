import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  Skeleton,
} from "@/components/ui";
import { cn } from "@/lib/utils";

export interface JobBreakdownData {
  open: number | null;
  closed: number | null;
  total: number | null;
}

export interface CandidateBreakdownData {
  total: number | null;
  completed: number | null;
  pending: number | null;
  processing: number | null;
  failed: number | null;
  notStarted: number | null;
}

function BreakdownRow({
  label,
  count,
  total,
  barClass,
  href,
}: {
  label: string;
  count: number | null;
  total: number | null;
  barClass: string;
  href?: string;
}) {
  const unavailable = count === null;
  const pct =
    count !== null && total !== null && total > 0
      ? Math.min(100, Math.round((count / total) * 100))
      : null;

  const content = (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-text-body">{label}</span>
        {unavailable ? (
          <span className="font-medium text-text-muted">Unavailable</span>
        ) : (
          <span className="font-semibold text-text-primary tabular-nums">
            {count}
            {pct !== null ? (
              <span className="ml-1.5 font-normal text-text-secondary">
                ({pct}%)
              </span>
            ) : null}
          </span>
        )}
      </div>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-surface-muted"
        aria-hidden="true"
      >
        {pct !== null ? (
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-[var(--hl-duration-base)] ease-[var(--hl-ease)]",
              barClass
            )}
            style={{ width: `${pct}%` }}
          />
        ) : null}
      </div>
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="block rounded-[var(--radius-control)] p-1.5 -mx-1.5 transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
      >
        {content}
      </Link>
    );
  }
  return content;
}

export function RecruitmentOverviewCard({
  jobs,
  candidates,
  isJobsLoading,
  isCandidatesLoading,
  jobsError,
  candidatesError,
  onRetryJobs,
  onRetryCandidates,
}: {
  jobs: JobBreakdownData;
  candidates: CandidateBreakdownData;
  isJobsLoading: boolean;
  isCandidatesLoading: boolean;
  jobsError: string | null;
  candidatesError: string | null;
  onRetryJobs: () => void;
  onRetryCandidates: () => void;
}) {
  const inProgress =
    candidates.pending !== null && candidates.processing !== null
      ? candidates.pending + candidates.processing
      : null;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle>Recruitment overview</CardTitle>
            <CardDescription>
              Live organization-wide counts from jobs and candidates APIs.
            </CardDescription>
          </div>
          <Badge size="sm" variant="neutral">
            Live
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Jobs status distribution */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
              Job status (non-archived)
            </h4>
            <Link
              href="/jobs"
              className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700"
            >
              Manage
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>

          {isJobsLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
            </div>
          ) : jobsError ? (
            <ErrorState
              title="Job counts unavailable"
              description={jobsError}
              onRetry={onRetryJobs}
              className="py-6"
            />
          ) : (
            <div className="space-y-2.5">
              <BreakdownRow
                label="Open jobs"
                count={jobs.open}
                total={jobs.total}
                barClass="bg-success-600"
                href="/jobs?status=open"
              />
              <BreakdownRow
                label="Closed jobs"
                count={jobs.closed}
                total={jobs.total}
                barClass="bg-slate-400"
                href="/jobs?status=closed"
              />
            </div>
          )}
        </div>

        <div className="h-px bg-border-subtle/80" aria-hidden="true" />

        {/* Candidate extraction status distribution */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
              Candidate extraction status
            </h4>
            <Link
              href="/candidates"
              className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700"
            >
              View pool
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>

          {isCandidatesLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
              <Skeleton className="h-6 w-full" />
            </div>
          ) : candidatesError ? (
            <ErrorState
              title="Candidate counts unavailable"
              description={candidatesError}
              onRetry={onRetryCandidates}
              className="py-6"
            />
          ) : (
            <div className="space-y-2.5">
              <BreakdownRow
                label="Extracted profiles"
                count={candidates.completed}
                total={candidates.total}
                barClass="bg-brand-600"
              />
              <BreakdownRow
                label="Pending / processing"
                count={inProgress}
                total={candidates.total}
                barClass="bg-warning-500"
              />
              <BreakdownRow
                label="Not started"
                count={candidates.notStarted}
                total={candidates.total}
                barClass="bg-slate-300"
              />
              <BreakdownRow
                label="Failed extraction"
                count={candidates.failed}
                total={candidates.total}
                barClass="bg-danger-500"
              />
            </div>
          )}
        </div>

        <div className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle px-3.5 py-3 text-xs leading-relaxed text-text-secondary">
          <strong className="font-semibold text-text-body">
            Org-wide shortlist &amp; hired totals unavailable:
          </strong>{" "}
          The backend tracks pipeline stages per job rather than across the
          whole organization.{" "}
          <Link
            href="/shortlists"
            className="font-semibold text-brand-600 hover:text-brand-700 hover:underline"
          >
            Open Shortlists
          </Link>{" "}
          to inspect shortlisted candidates for each job.
        </div>
      </CardContent>
    </Card>
  );
}
