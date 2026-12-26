"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Briefcase,
  Download,
  FileText,
  RefreshCw,
  RotateCcw,
  Trash2,
  UserRound,
} from "lucide-react";
import { ResumeProfileView } from "@/components/resumes/resume-profile";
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
  ConfirmDialog,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
} from "@/components/ui";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { candidatesApi, resumesApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import { getJobStatusMeta } from "@/lib/jobs/labels";
import { triggerResumeDownload } from "@/lib/resumes/download";
import {
  EXTRACTION_STATUS_META,
  formatDurationMs,
  formatFileSize,
  formatUsdCost,
  isExtractionActive,
  isProcessingActive,
  PROCESSING_STATUS_META,
  RESUME_POLL_INTERVAL_MS,
} from "@/lib/resumes/labels";
import type {
  CandidateDetail,
  ResumeDetail,
  ResumeExtractionRead,
} from "@/lib/types/api";
import { formatDate, formatDateTime } from "@/lib/utils";

function MetadataRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border-subtle/60 pb-2.5 last:border-b-0 last:pb-0">
      <dt className="shrink-0 text-xs font-medium text-text-secondary">
        {label}
      </dt>
      <dd className="min-w-0 break-words text-right text-sm font-medium text-text-primary">
        {children}
      </dd>
    </div>
  );
}

function extractionMessage(extraction: ResumeExtractionRead): string {
  switch (extraction.extraction_status) {
    case "not_started":
      return "AI extraction has not started for this resume.";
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

export default function ResumeDetailsPage() {
  const params = useParams<{ resumeId: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const resumeId = typeof params.resumeId === "string" ? params.resumeId : "";

  const [resume, setResume] = React.useState<ResumeDetail | null>(null);
  const [extraction, setExtraction] =
    React.useState<ResumeExtractionRead | null>(null);
  const [candidate, setCandidate] = React.useState<CandidateDetail | null>(
    null
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notFound, setNotFound] = React.useState(false);
  const [extractionError, setExtractionError] = React.useState<string | null>(
    null
  );
  const [candidateError, setCandidateError] = React.useState<string | null>(
    null
  );
  const [pollError, setPollError] = React.useState<string | null>(null);
  const [isPolling, setIsPolling] = React.useState(false);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [isDownloading, setIsDownloading] = React.useState(false);
  const [isRetrying, setIsRetrying] = React.useState(false);
  const [actionMessage, setActionMessage] = React.useState<{
    variant: "success" | "info" | "danger";
    text: string;
  } | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const hasLoadedRef = React.useRef(false);

  const loadDetail = React.useCallback(
    async (signal?: AbortSignal, preserve = false) => {
      if (!resumeId) {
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
      setExtractionError(null);
      setCandidateError(null);
      setPollError(null);

      try {
        const loadedResume = await resumesApi.get(resumeId, signal);
        if (signal?.aborted) return;
        hasLoadedRef.current = true;
        setResume(loadedResume);

        const [extractionResult, candidateResult] = await Promise.allSettled([
          resumesApi.getExtraction(resumeId, signal),
          candidatesApi.get(loadedResume.candidate_id, signal),
        ]);
        if (signal?.aborted) return;

        if (extractionResult.status === "fulfilled") {
          setExtraction(extractionResult.value);
          setExtractionError(null);
        } else {
          const reason: unknown = extractionResult.reason;
          if (!(reason instanceof DOMException && reason.name === "AbortError")) {
            setExtractionError(
              getReadableErrorMessage(
                reason,
                "Unable to load extraction details."
              )
            );
          }
        }

        if (candidateResult.status === "fulfilled") {
          setCandidate(candidateResult.value);
          setCandidateError(null);
        } else {
          const reason: unknown = candidateResult.reason;
          if (!(reason instanceof DOMException && reason.name === "AbortError")) {
            setCandidateError(
              getReadableErrorMessage(
                reason,
                "Unable to load candidate details."
              )
            );
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        if (err instanceof ApiError && err.isNotFound) {
          setNotFound(true);
          setResume(null);
          setExtraction(null);
          setCandidate(null);
        } else {
          setError(
            getReadableErrorMessage(err, "Unable to load resume details.")
          );
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [resumeId]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadDetail(controller.signal, hasLoadedRef.current);
    return () => controller.abort();
  }, [loadDetail, refreshKey]);

  const processingActive = resume
    ? isProcessingActive(resume.processing_status)
    : false;
  const extractionActive = extraction
    ? isExtractionActive(extraction.extraction_status)
    : false;
  const shouldPoll = Boolean(
    !isLoading &&
      !error &&
      !notFound &&
      resume &&
      (processingActive || extractionActive)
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
        const [updatedResume, updatedExtraction] = await Promise.all([
          resumesApi.get(resumeId, controller.signal),
          resumesApi.getExtraction(resumeId, controller.signal),
        ]);
        if (cancelled) return;
        setResume(updatedResume);
        setExtraction(updatedExtraction);
        setExtractionError(null);
        setPollError(null);

        const stillActive =
          isProcessingActive(updatedResume.processing_status) ||
          isExtractionActive(updatedExtraction.extraction_status);
        if (stillActive) {
          timer = window.setTimeout(poll, RESUME_POLL_INTERVAL_MS);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setPollError(
          getReadableErrorMessage(err, "Unable to refresh resume status.")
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
  }, [refreshKey, resumeId, shouldPoll]);

  function triggerRefresh() {
    setRefreshKey((key) => key + 1);
  }

  async function handleDownload() {
    if (!resume) return;
    setActionMessage(null);
    setIsDownloading(true);
    try {
      await triggerResumeDownload(resume.id, resume.original_filename);
    } catch (err) {
      setActionMessage({
        variant: "danger",
        text: getReadableErrorMessage(err, "Unable to download resume file."),
      });
    } finally {
      setIsDownloading(false);
    }
  }

  async function handleRetryExtraction() {
    if (!resume) return;
    setActionMessage(null);
    setIsRetrying(true);
    try {
      const response = await resumesApi.retryExtraction(resume.id);
      if (response.status === "already_completed") {
        setActionMessage({
          variant: "info",
          text: "AI extraction is already completed for this resume.",
        });
      } else if (response.status === "already_processing") {
        setActionMessage({
          variant: "info",
          text: "AI extraction is already running for this resume.",
        });
      } else {
        setActionMessage({
          variant: "success",
          text: "AI extraction has been queued. Status will update automatically.",
        });
      }
      triggerRefresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        setActionMessage({
          variant: "danger",
          text: getReadableErrorMessage(
            err,
            "AI extraction is currently unavailable or not configured."
          ),
        });
      } else {
        setActionMessage({
          variant: "danger",
          text: getReadableErrorMessage(err, "Unable to retry AI extraction."),
        });
      }
    } finally {
      setIsRetrying(false);
    }
  }

  async function confirmDeleteResume() {
    if (!resume) return;
    setDeleteError(null);
    setIsDeleting(true);
    try {
      await resumesApi.remove(resume.id);
      setDeleteDialogOpen(false);
      router.replace("/resumes");
    } catch (err) {
      setDeleteError(
        getReadableErrorMessage(err, "Unable to delete this resume.")
      );
    } finally {
      setIsDeleting(false);
    }
  }

  const breadcrumbItems = [
    { label: "Resumes", href: "/resumes" },
    resume
      ? { label: resume.original_filename }
      : { label: "Resume details" },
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
          Loading resume details...
        </span>
        <Skeleton className="h-20 w-full rounded-[var(--radius-card)]" />
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardContent className="space-y-3 py-6">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-3 py-6">
                <Skeleton className="h-4 w-40" />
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
          eyebrow="Resume details"
          title="Resume details"
          description="Review resume processing, extraction metadata, and candidate information."
        />
        <ErrorState
          title="Failed to load resume"
          description={error}
          onRetry={triggerRefresh}
          action={
            <Link
              href="/resumes"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Back to resumes
            </Link>
          }
        />
      </div>
    );
  }

  if (notFound || !resume) {
    return (
      <div className="space-y-6">
        <Breadcrumbs items={breadcrumbItems} />
        <PageHeader
          eyebrow="Resume details"
          title="Resume details"
          description="Review resume processing, extraction metadata, and candidate information."
        />
        <EmptyState
          icon={<FileText className="h-5 w-5" aria-hidden="true" />}
          title="Resume not found"
          description="This resume may belong to an archived job or does not exist in your organization."
          action={
            <Link
              href="/resumes"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Back to resumes
            </Link>
          }
        />
      </div>
    );
  }

  const processingMeta = PROCESSING_STATUS_META[resume.processing_status];
  const extractionMeta = extraction
    ? EXTRACTION_STATUS_META[extraction.extraction_status]
    : null;
  const associatedJob =
    candidate?.jobs.find((job) => job.id === resume.job_id) ?? null;
  const jobTitle = associatedJob?.title ?? null;
  const structuredProfile = extraction?.structured_profile ?? null;
  const hasExtractedText =
    typeof resume.extracted_text === "string" &&
    resume.extracted_text.trim().length > 0;

  return (
    <div className="space-y-6">
      <Breadcrumbs items={breadcrumbItems} />

      <PageHeader
        eyebrow="Resume details"
        title={resume.original_filename}
        description={`Uploaded ${formatDate(resume.created_at)}${jobTitle ? ` for ${jobTitle}` : ""}.`}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              isLoading={isDownloading}
              onClick={() => void handleDownload()}
              leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Download PDF
            </Button>
            {resume.processing_status === "completed" &&
            extraction?.extraction_status !== "completed" ? (
              <Button
                variant="outline"
                size="sm"
                isLoading={isRetrying}
                disabled={processingActive || extractionActive || isRetrying}
                onClick={() => void handleRetryExtraction()}
                leftIcon={
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                }
              >
                {extractionActive
                  ? "Extracting..."
                  : isRetrying
                    ? "Queueing..."
                    : "Retry extraction"}
              </Button>
            ) : null}
            {isAdmin ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteDialogOpen(true);
                }}
                leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Delete
              </Button>
            ) : null}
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
              href="/resumes"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to resumes
            </Link>
          </>
        }
      />

      {actionMessage ? (
        <Alert
          variant={actionMessage.variant}
          onDismiss={() => setActionMessage(null)}
        >
          {actionMessage.text}
        </Alert>
      ) : null}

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

      {extractionError ? (
        <Alert variant="warning" title="Extraction details unavailable">
          <p>{extractionError}</p>
        </Alert>
      ) : null}

      {candidateError ? (
        <Alert variant="warning" title="Candidate details unavailable">
          <p>{candidateError}</p>
        </Alert>
      ) : null}

      {resume.extraction_error ? (
        <Alert variant="danger" title="PDF processing failed">
          <p>{resume.extraction_error}</p>
        </Alert>
      ) : null}

      <Card>
        <div className="h-1.5 w-full rounded-t-[var(--radius-card)] bg-gradient-to-r from-brand-500 via-accent-500 to-brand-400" />
        <CardContent className="grid gap-4 py-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs font-medium text-text-secondary">
              Processing status
            </p>
            <div className="mt-1.5">
              <Badge variant={processingMeta.variant} dot>
                {processingMeta.label}
              </Badge>
            </div>
          </div>
          <div>
            <p className="text-xs font-medium text-text-secondary">
              Extraction status
            </p>
            <div className="mt-1.5">
              {extractionMeta ? (
                <Badge variant={extractionMeta.variant} dot>
                  {extractionMeta.label}
                </Badge>
              ) : (
                <Badge variant="neutral" dot>
                  Unavailable
                </Badge>
              )}
            </div>
          </div>
          <div>
            <p className="text-xs font-medium text-text-secondary">Uploaded</p>
            <p className="mt-1.5 text-sm font-semibold text-text-primary tabular-nums">
              {formatDateTime(resume.created_at)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium text-text-secondary">Page count</p>
            <p className="mt-1.5 text-sm font-semibold text-text-primary tabular-nums">
              {resume.page_count != null ? resume.page_count : "Not available"}
            </p>
          </div>
        </CardContent>
      </Card>

      <div
        className="rounded-[var(--radius-control)] border border-border-subtle/80 bg-surface px-4 py-2.5 text-xs text-text-secondary"
        aria-live="polite"
      >
        {pollError
          ? "Automatic status updates are paused. Use Retry status check to try again."
          : shouldPoll
            ? isPolling
              ? "Checking resume and extraction status..."
              : "Resume and extraction statuses refresh automatically until processing finishes."
            : "No automatic status updates are currently needed."}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Candidate profile</CardTitle>
              <CardDescription>
                Candidate record associated with this uploaded resume.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {candidate ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <Avatar
                      value={candidate.full_name ?? candidate.email}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-base font-semibold text-text-primary">
                        {candidate.full_name ?? "Unnamed candidate"}
                      </p>
                      <p className="truncate text-sm text-text-secondary">
                        {candidate.email ?? "Email pending extraction"}
                      </p>
                    </div>
                  </div>
                  <dl className="grid gap-3 sm:grid-cols-2">
                    <MetadataRow label="Email">
                      {candidate.email ?? "Email pending extraction"}
                    </MetadataRow>
                    <MetadataRow label="Phone">
                      {candidate.phone ?? "Phone not available"}
                    </MetadataRow>
                    <MetadataRow label="Resumes">
                      {candidate.resume_count}
                    </MetadataRow>
                    <MetadataRow label="Added">
                      {formatDate(candidate.created_at)}
                    </MetadataRow>
                  </dl>
                  <Link
                    href={`/candidates/${candidate.id}`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    View candidate profile
                  </Link>
                </div>
              ) : (
                <div className="flex items-start gap-3 text-sm text-text-secondary">
                  <UserRound
                    className="mt-0.5 h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <p>
                    Candidate contact details are unavailable. Extracted
                    profile data may still appear below.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Extracted candidate profile</CardTitle>
              <CardDescription>
                Structured profile produced by AI extraction from this resume.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {structuredProfile ? (
                <ResumeProfileView profile={structuredProfile} />
              ) : (
                <p className="text-sm text-text-secondary">
                  {extraction
                    ? extractionMessage(extraction)
                    : extractionError
                      ? "Extraction details could not be loaded. Refresh to try again."
                      : "No extraction details are available yet."}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Extracted text</CardTitle>
              <CardDescription>
                Text extracted directly from the uploaded PDF.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {hasExtractedText ? (
                <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle p-4 font-sans text-sm leading-relaxed text-text-body">
                  {resume.extracted_text}
                </pre>
              ) : (
                <p className="text-sm text-text-secondary">
                  {resume.processing_status === "failed"
                    ? "No extracted text is available because PDF processing failed."
                    : resume.processing_status === "completed"
                      ? "No extractable text is available for this resume."
                      : "Extracted text will appear here after PDF processing completes."}
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Associated job</CardTitle>
              <CardDescription>
                Job that received this resume upload.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
                  <Briefcase className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-text-primary">
                    {associatedJob?.title ?? "Job details unavailable"}
                  </p>
                  {associatedJob?.department ? (
                    <p className="mt-0.5 text-xs text-text-secondary">
                      {associatedJob.department}
                    </p>
                  ) : null}
                </div>
              </div>
              {associatedJob ? (
                <div className="flex flex-wrap items-center gap-2">
                  {associatedJob.archived_at ? (
                    <Badge variant="neutral">Archived</Badge>
                  ) : (
                    <Badge
                      variant={getJobStatusMeta(associatedJob.status).variant}
                      dot
                    >
                      {getJobStatusMeta(associatedJob.status).label}
                    </Badge>
                  )}
                  <Badge variant="neutral">
                    {associatedJob.resume_count}{" "}
                    {associatedJob.resume_count === 1
                      ? "resume"
                      : "resumes"}
                  </Badge>
                </div>
              ) : null}
              <Link
                href={`/jobs/${resume.job_id}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                View job
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Resume metadata</CardTitle>
              <CardDescription>File and processing timestamps.</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3.5">
                <MetadataRow label="Uploaded">
                  {formatDateTime(resume.created_at)}
                </MetadataRow>
                <MetadataRow label="Last updated">
                  {formatDateTime(resume.updated_at)}
                </MetadataRow>
                <MetadataRow label="File size">
                  {formatFileSize(resume.file_size)}
                </MetadataRow>
                <MetadataRow label="Page count">
                  {resume.page_count != null
                    ? resume.page_count
                    : "Not available"}
                </MetadataRow>
                <MetadataRow label="MIME type">
                  {resume.mime_type}
                </MetadataRow>
                <MetadataRow label="Processing started">
                  {formatDateTime(resume.processing_started_at)}
                </MetadataRow>
                <MetadataRow label="Processed">
                  {formatDateTime(resume.processed_at)}
                </MetadataRow>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Extraction metadata</CardTitle>
              <CardDescription>
                Latest AI extraction attempt for this resume.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {extraction ? (
                <dl className="space-y-3.5">
                  <MetadataRow label="Status">
                    <Badge
                      variant={EXTRACTION_STATUS_META[extraction.extraction_status].variant}
                      dot
                    >
                      {EXTRACTION_STATUS_META[extraction.extraction_status].label}
                    </Badge>
                  </MetadataRow>
                  <MetadataRow label="Model">
                    {extraction.model_name ?? "—"}
                  </MetadataRow>
                  <MetadataRow label="Prompt version">
                    {extraction.prompt_version ?? "—"}
                  </MetadataRow>
                  <MetadataRow label="Attempt">
                    {extraction.attempt_number ?? "—"}
                  </MetadataRow>
                  <MetadataRow label="Input tokens">
                    {extraction.input_tokens ?? "—"}
                  </MetadataRow>
                  <MetadataRow label="Output tokens">
                    {extraction.output_tokens ?? "—"}
                  </MetadataRow>
                  <MetadataRow label="Total tokens">
                    {extraction.total_tokens ?? "—"}
                  </MetadataRow>
                  <MetadataRow label="Estimated cost (USD)">
                    {formatUsdCost(extraction.estimated_cost)}
                  </MetadataRow>
                  <MetadataRow label="Processing duration">
                    {formatDurationMs(extraction.processing_duration_ms)}
                  </MetadataRow>
                  {extraction.error_category ? (
                    <MetadataRow label="Error category">
                      {extraction.error_category}
                    </MetadataRow>
                  ) : null}
                  <MetadataRow label="Processing timestamp">
                    {formatDateTime(extraction.processing_timestamp)}
                  </MetadataRow>
                </dl>
              ) : (
                <p className="text-sm text-text-secondary">
                  {extractionError
                    ? "Extraction metadata is unavailable."
                    : "No extraction attempt has started for this resume."}
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={deleteDialogOpen}
        onCancel={() => {
          setDeleteDialogOpen(false);
          setDeleteError(null);
        }}
        title="Delete resume?"
        description={`This permanently deletes "${resume.original_filename}" and its extraction history. The associated candidate and job will be preserved.`}
        confirmLabel="Delete resume"
        variant="danger"
        isLoading={isDeleting}
        error={deleteError}
        onConfirm={() => void confirmDeleteResume()}
      />
    </div>
  );
}
