"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  BookmarkCheck,
  Briefcase,
  Calendar,
  Clock,
  FileText,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { ResumeProfileView } from "@/components/resumes/resume-profile";
import { CandidateWorkflowPanel } from "@/components/workflow/candidate-workflow-panel";
import {
  Alert,
  Avatar,
  Badge,
  Breadcrumbs,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Label,
  PageHeader,
  Select,
  Skeleton,
} from "@/components/ui";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { candidatesApi } from "@/lib/api/services";
import { isCandidateDetailActive } from "@/lib/candidates/labels";
import { getJobStatusMeta } from "@/lib/jobs/labels";
import {
  EXTRACTION_STATUS_META,
  formatFileSize,
  PROCESSING_STATUS_META,
  RESUME_POLL_INTERVAL_MS,
} from "@/lib/resumes/labels";
import type { CandidateDetail, ExtractionStatus } from "@/lib/types/api";
import { formatDate, formatDateTime } from "@/lib/utils";

function MetadataRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border-subtle/60 pb-3 last:border-b-0 last:pb-0">
      <dt className="shrink-0 text-xs font-medium text-text-secondary">
        {label}
      </dt>
      <dd className="min-w-0 break-words text-right text-sm font-medium text-text-primary">
        {children}
      </dd>
    </div>
  );
}

function extractionMessage(status: ExtractionStatus): string {
  switch (status) {
    case "not_started":
      return "AI extraction has not started for this candidate.";
    case "pending":
      return "AI extraction is queued and will appear here when complete.";
    case "processing":
      return "AI extraction is in progress. This section updates automatically.";
    case "failed":
      return "AI extraction failed; no structured profile is available.";
    case "completed":
      return "Extraction completed but no validated structured profile is available.";
  }
}

export default function CandidateDetailsPage() {
  const params = useParams<{ candidateId: string }>();
  const candidateId =
    typeof params.candidateId === "string" ? params.candidateId : "";

  const [candidate, setCandidate] = React.useState<CandidateDetail | null>(
    null
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notFound, setNotFound] = React.useState(false);
  const [pollError, setPollError] = React.useState<string | null>(null);
  const [isPolling, setIsPolling] = React.useState(false);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [selectedWorkflowJobId, setSelectedWorkflowJobId] =
    React.useState<string>("");
  const hasLoadedRef = React.useRef(false);

  const loadCandidate = React.useCallback(
    async (signal?: AbortSignal, preserve = false) => {
      if (!candidateId) {
        setNotFound(true);
        setIsLoading(false);
        return;
      }

      if (preserve) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setError(null);
      setNotFound(false);
      setPollError(null);
      setIsPolling(false);

      try {
        const loadedCandidate = await candidatesApi.get(
          candidateId,
          signal
        );
        if (signal?.aborted) return;
        hasLoadedRef.current = true;
        setCandidate(loadedCandidate);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        if (err instanceof ApiError && err.isNotFound) {
          setNotFound(true);
          setCandidate(null);
        } else {
          setError(
            getReadableErrorMessage(err, "Unable to load candidate profile.")
          );
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [candidateId]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadCandidate(controller.signal, hasLoadedRef.current);
    return () => controller.abort();
  }, [loadCandidate, refreshKey]);

  const shouldPoll = Boolean(
    !isLoading &&
      !isRefreshing &&
      !error &&
      !notFound &&
      candidate &&
      isCandidateDetailActive(candidate)
  );

  React.useEffect(() => {
    if (!shouldPoll) return;

    const controller = new AbortController();
    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      if (cancelled) return;
      setIsPolling(true);
      try {
        const updatedCandidate = await candidatesApi.get(
          candidateId,
          controller.signal
        );
        if (cancelled) return;
        setCandidate(updatedCandidate);
        setPollError(null);
        if (isCandidateDetailActive(updatedCandidate)) {
          timer = window.setTimeout(poll, RESUME_POLL_INTERVAL_MS);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setPollError(
          getReadableErrorMessage(
            err,
            "Unable to refresh candidate statuses."
          )
        );
      } finally {
        if (!cancelled) setIsPolling(false);
      }
    };

    timer = window.setTimeout(poll, RESUME_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [candidateId, refreshKey, shouldPoll]);

  function triggerRefresh() {
    setRefreshKey((key) => key + 1);
  }

  const breadcrumbItems = [
    { label: "Candidates", href: "/candidates" },
    candidate
      ? {
          label:
            candidate.full_name ??
            candidate.email ??
            "Unnamed candidate",
        }
      : { label: "Candidate profile" },
  ];

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Breadcrumbs items={breadcrumbItems} />
        <div className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-4 w-48" />
        </div>
        <span role="status" className="sr-only">
          Loading candidate profile...
        </span>
        <Skeleton className="h-44 w-full rounded-[var(--radius-card)]" />
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardContent className="space-y-3 py-6">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-3 py-6">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardContent className="space-y-4 py-6">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <Breadcrumbs items={breadcrumbItems} />
        <PageHeader
          eyebrow="Candidate profile"
          title="Candidate profile"
          description="Review candidate contact details, extracted profile, associated jobs, and resumes."
        />
        <ErrorState
          title="Failed to load candidate profile"
          description={error}
          onRetry={triggerRefresh}
          action={
            <Link
              href="/candidates"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Back to candidates
            </Link>
          }
        />
      </div>
    );
  }

  if (notFound || !candidate) {
    return (
      <div className="space-y-6">
        <Breadcrumbs items={breadcrumbItems} />
        <PageHeader
          eyebrow="Candidate profile"
          title="Candidate profile"
          description="Review candidate contact details, extracted profile, associated jobs, and resumes."
        />
        <EmptyState
          icon={<UserRound className="h-5 w-5" aria-hidden="true" />}
          title="Candidate not found"
          description="This candidate may not exist in your organization."
          action={
            <Link
              href="/candidates"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Back to candidates
            </Link>
          }
        />
      </div>
    );
  }

  const displayName = candidate.full_name ?? "Unnamed candidate";
  const extractionMeta =
    EXTRACTION_STATUS_META[candidate.extraction_status];
  const visibleSkills = candidate.skills.slice(0, 8);
  const remainingSkills = candidate.skills.length - visibleSkills.length;
  const activeWorkflowJob =
    candidate.jobs.find((job) => job.id === selectedWorkflowJobId) ??
    candidate.jobs.find((job) => !job.archived_at) ??
    candidate.jobs[0] ??
    null;

  return (
    <div className="space-y-6">
      <Breadcrumbs items={breadcrumbItems} />

      <PageHeader
        eyebrow="Candidate profile"
        title={displayName}
        description={`Candidate since ${formatDate(candidate.created_at)} · ${candidate.resume_count} ${candidate.resume_count === 1 ? "resume" : "resumes"} on file.`}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={triggerRefresh}
              disabled={isLoading || isRefreshing}
              leftIcon={
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoading || isRefreshing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              }
            >
              Refresh
            </Button>
            <Link
              href="/candidates"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to candidates
            </Link>
          </>
        }
      />

      {pollError ? (
        <Alert variant="warning" title="Status refresh failed">
          <p>{pollError}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2 bg-surface"
            onClick={triggerRefresh}
          >
            Retry status check
          </Button>
        </Alert>
      ) : null}

      {/* Candidate Profile Header Card */}
      <Card>
        <div className="h-1.5 w-full rounded-t-[var(--radius-card)] bg-gradient-to-r from-brand-500 via-accent-500 to-brand-400" />
        <CardContent className="space-y-5 py-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-4">
              <Avatar
                value={candidate.full_name ?? candidate.email}
                size="lg"
              />
              <div className="min-w-0 space-y-1.5">
                <p className="truncate text-lg font-semibold tracking-[-0.02em] text-text-primary">
                  {displayName}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-secondary">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <Mail
                      className="h-3.5 w-3.5 shrink-0 text-text-muted"
                      aria-hidden="true"
                    />
                    {candidate.email ? (
                      <a
                        href={`mailto:${candidate.email}`}
                        className="truncate transition-colors hover:text-brand-700 hover:underline"
                      >
                        {candidate.email}
                      </a>
                    ) : (
                      <span>Email not available</span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Phone
                      className="h-3.5 w-3.5 shrink-0 text-text-muted"
                      aria-hidden="true"
                    />
                    <span className="break-words">
                      {candidate.phone ?? "Phone not available"}
                    </span>
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <Badge variant={extractionMeta.variant} dot>
                {extractionMeta.label}
              </Badge>
            </div>
          </div>

          <dl className="grid gap-3 rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-brand-600 ring-1 ring-inset ring-border-subtle">
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div>
                <dt className="text-[11px] font-medium text-text-secondary">
                  Resumes
                </dt>
                <dd className="text-sm font-semibold text-text-primary tabular-nums">
                  {candidate.resume_count}
                </dd>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-brand-600 ring-1 ring-inset ring-border-subtle">
                <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div>
                <dt className="text-[11px] font-medium text-text-secondary">
                  Linked jobs
                </dt>
                <dd className="text-sm font-semibold text-text-primary tabular-nums">
                  {candidate.jobs.length}
                </dd>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-brand-600 ring-1 ring-inset ring-border-subtle">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div>
                <dt className="text-[11px] font-medium text-text-secondary">
                  Added
                </dt>
                <dd className="text-sm font-semibold text-text-primary tabular-nums">
                  {formatDate(candidate.created_at)}
                </dd>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface text-brand-600 ring-1 ring-inset ring-border-subtle">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div>
                <dt className="text-[11px] font-medium text-text-secondary">
                  Last updated
                </dt>
                <dd className="text-sm font-semibold text-text-primary tabular-nums">
                  {formatDateTime(candidate.updated_at)}
                </dd>
              </div>
            </div>
          </dl>

          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
              <Sparkles
                className="h-3.5 w-3.5 text-brand-600"
                aria-hidden="true"
              />
              Key extracted skills
            </p>
            {candidate.skills.length === 0 ? (
              <p className="text-sm text-text-secondary">
                No skills extracted yet.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {visibleSkills.map((skill) => (
                  <Badge key={skill} variant="neutral">
                    {skill}
                  </Badge>
                ))}
                {remainingSkills > 0 ? (
                  <Badge variant="brand">+{remainingSkills} more</Badge>
                ) : null}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <div
        className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-border-subtle/80 bg-surface px-4 py-2.5 text-xs text-text-secondary"
        aria-live="polite"
      >
        <span>
          {pollError
            ? "Automatic status updates are paused. Use Retry status check to try again."
            : shouldPoll
              ? isPolling
                ? "Checking candidate and resume statuses..."
                : "Candidate and resume statuses refresh automatically until processing finishes."
              : "No automatic status updates are currently needed."}
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Extracted candidate profile</CardTitle>
              <CardDescription>
                Structured summary, skills, work experience, education, and
                certifications from the current extraction.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {candidate.extracted_profile ? (
                <ResumeProfileView profile={candidate.extracted_profile} />
              ) : (
                <div className="rounded-[var(--radius-control)] border border-dashed border-border-strong bg-surface-subtle/70 px-4 py-6 text-center">
                  <p className="text-sm text-text-secondary">
                    {extractionMessage(candidate.extraction_status)}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <CardTitle>Recruiter workflow</CardTitle>
                  <CardDescription>
                    Manage shortlisting, hiring stages, explicit decisions, and
                    transition history per job.
                  </CardDescription>
                </div>
                {candidate.jobs.length > 1 && activeWorkflowJob ? (
                  <div className="space-y-1 sm:w-64">
                    <Label
                      htmlFor="candidate-workflow-job"
                      className="text-xs"
                    >
                      Job requisition
                    </Label>
                    <Select
                      id="candidate-workflow-job"
                      value={activeWorkflowJob.id}
                      onChange={(event) =>
                        setSelectedWorkflowJobId(event.target.value)
                      }
                      className="h-9 text-xs"
                    >
                      {candidate.jobs.map((job) => (
                        <option key={job.id} value={job.id}>
                          {job.title}
                          {job.archived_at ? " (archived)" : ""}
                        </option>
                      ))}
                    </Select>
                  </div>
                ) : null}
              </div>
            </CardHeader>
            <CardContent>
              {activeWorkflowJob ? (
                <CandidateWorkflowPanel
                  jobId={activeWorkflowJob.id}
                  jobTitle={activeWorkflowJob.title}
                  candidateId={candidate.id}
                  candidateName={displayName}
                  archived={Boolean(activeWorkflowJob.archived_at)}
                  onWorkflowChanged={triggerRefresh}
                />
              ) : (
                <p className="text-sm text-text-secondary">
                  Workflow actions become available once this candidate has a
                  resume linked to an active job.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Resumes</CardTitle>
              <CardDescription>
                Uploaded resumes linked to this candidate.
              </CardDescription>
            </CardHeader>
            {candidate.resumes.length === 0 ? (
              <CardContent>
                <p className="text-sm text-text-secondary">
                  No resumes are linked to this candidate yet.
                </p>
              </CardContent>
            ) : (
              <CardContent className="p-0">
                <ul className="divide-y divide-border-subtle/80">
                  {candidate.resumes.map((resume) => {
                    const processingMeta =
                      PROCESSING_STATUS_META[resume.processing_status];
                    const resumeExtractionMeta =
                      EXTRACTION_STATUS_META[
                        resume.extraction.extraction_status
                      ];
                    return (
                      <li
                        key={resume.id}
                        className="space-y-3 px-6 py-4 transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-subtle/60"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex items-start gap-3">
                              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
                                <FileText
                                  className="h-4 w-4"
                                  aria-hidden="true"
                                />
                              </span>
                              <div className="min-w-0">
                                <Link
                                  href={`/resumes/${resume.id}`}
                                  className="inline-flex max-w-full items-center gap-1 break-words text-sm font-semibold text-text-primary underline-offset-2 hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
                                >
                                  <span>{resume.original_filename}</span>
                                  <ArrowUpRight
                                    className="h-3.5 w-3.5 shrink-0 text-text-muted"
                                    aria-hidden="true"
                                  />
                                </Link>
                                <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
                                  Uploaded {formatDate(resume.uploaded_at)} ·{" "}
                                  {formatFileSize(resume.file_size)} ·{" "}
                                  {resume.page_count != null
                                    ? `${resume.page_count} ${resume.page_count === 1 ? "page" : "pages"}`
                                    : "Page count unavailable"}
                                </p>
                              </div>
                            </div>
                            <p className="pl-12 text-xs text-text-secondary">
                              Job:{" "}
                              <Link
                                href={`/jobs/${resume.job_id}`}
                                className="font-medium text-text-body underline-offset-2 hover:text-brand-700 hover:underline"
                              >
                                {resume.job_title}
                              </Link>
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1.5 pl-12 sm:justify-end sm:pl-0">
                            <Badge variant={processingMeta.variant} dot>
                              {processingMeta.label}
                            </Badge>
                            <Badge
                              variant={resumeExtractionMeta.variant}
                              dot
                            >
                              {resumeExtractionMeta.label}
                            </Badge>
                          </div>
                        </div>
                        {resume.extraction.error_category ? (
                          <div className="ml-12 rounded-[var(--radius-control)] border border-danger-200 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-700">
                            Extraction error:{" "}
                            {resume.extraction.error_category}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Associated jobs</CardTitle>
              <CardDescription>
                Jobs connected to this candidate&apos;s resumes.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {candidate.jobs.length === 0 ? (
                <p className="text-sm text-text-secondary">
                  No jobs are linked to this candidate yet.
                </p>
              ) : (
                <ul className="space-y-3">
                  {candidate.jobs.map((job) => (
                    <li
                      key={job.id}
                      className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle/70 p-3.5 transition-colors duration-[var(--hl-duration-fast)] hover:border-border-strong hover:bg-surface"
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
                          <Briefcase
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </span>
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/jobs/${job.id}`}
                            className="break-words text-sm font-semibold text-text-primary underline-offset-2 hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
                          >
                            {job.title}
                          </Link>
                          {job.department ? (
                            <p className="mt-0.5 text-xs text-text-secondary">
                              {job.department}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/70 pt-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {job.archived_at ? (
                            <Badge size="sm" variant="neutral">
                              Archived
                            </Badge>
                          ) : (
                            <Badge
                              size="sm"
                              variant={getJobStatusMeta(job.status).variant}
                              dot
                            >
                              {getJobStatusMeta(job.status).label}
                            </Badge>
                          )}
                          <Badge size="sm" variant="neutral">
                            {job.resume_count}{" "}
                            {job.resume_count === 1 ? "resume" : "resumes"}
                          </Badge>
                        </div>
                        {!job.archived_at ? (
                          <div className="flex items-center gap-3">
                            <Link
                              href={`/jobs/${job.id}/matches`}
                              className="text-xs font-semibold text-brand-600 transition-colors hover:text-brand-700 hover:underline"
                            >
                              View matches
                            </Link>
                            <Link
                              href={`/jobs/${job.id}/matches?tab=shortlist`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary transition-colors hover:text-brand-700 hover:underline"
                            >
                              <BookmarkCheck
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              Shortlist
                            </Link>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Candidate metadata</CardTitle>
              <CardDescription>
                Record and extraction timestamps.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3">
                <MetadataRow label="Added">
                  {formatDateTime(candidate.created_at)}
                </MetadataRow>
                <MetadataRow label="Last updated">
                  {formatDateTime(candidate.updated_at)}
                </MetadataRow>
                <MetadataRow label="Resumes">
                  {candidate.resume_count}
                </MetadataRow>
                <MetadataRow label="Extraction status">
                  <Badge variant={extractionMeta.variant} dot>
                    {extractionMeta.label}
                  </Badge>
                </MetadataRow>
                <MetadataRow label="Candidate ID">
                  <span
                    className="font-mono text-xs text-text-secondary"
                    title={candidate.id}
                  >
                    {candidate.id}
                  </span>
                </MetadataRow>
              </dl>
            </CardContent>
          </Card>

          <div className="flex items-start gap-2.5 rounded-[var(--radius-card)] border border-brand-100 bg-brand-50/60 p-4 text-xs leading-relaxed text-brand-900">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
              aria-hidden="true"
            />
            <p>
              <strong>Human-in-the-loop hiring.</strong> AI extraction and match
              breakdowns are decision support only. All shortlisting and hiring
              decisions require explicit recruiter action.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
