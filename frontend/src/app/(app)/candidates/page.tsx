"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Archive,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Clock,
  FileText,
  FileUp,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { CandidateFormDialog } from "@/components/candidates/candidate-form-dialog";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
  Tooltip,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { candidatesApi, jobsApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import { isCandidateSummaryActive } from "@/lib/candidates/labels";
import {
  EXTRACTION_STATUS_META,
  EXTRACTION_STATUS_OPTIONS,
  PROCESSING_STATUS_META,
  RESUME_POLL_INTERVAL_MS,
} from "@/lib/resumes/labels";
import type {
  CandidateDetail,
  CandidateListParams,
  CandidateListResponse,
  CandidateSummary,
  ExtractionStatus,
} from "@/lib/types/api";
import { formatDate } from "@/lib/utils";

const DEFAULT_PAGE_SIZE = 20;
const DEBOUNCE_MS = 200;

interface CandidatesQuery {
  page: number;
  pageSize: number;
  search: string;
  skill: string;
  jobId: string;
  extractionStatus: ExtractionStatus | "";
}

const INITIAL_QUERY: CandidatesQuery = {
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  search: "",
  skill: "",
  jobId: "",
  extractionStatus: "",
};

function buildCandidateParams(query: CandidatesQuery): CandidateListParams {
  return {
    page: query.page,
    page_size: query.pageSize,
    search: query.search || undefined,
    skill: query.skill || undefined,
    job_id: query.jobId || undefined,
    extraction_status: query.extractionStatus || undefined,
    sort_by: "created_at",
    sort_order: "desc",
  };
}

function CandidatesQuerySync({
  onSync,
}: {
  onSync: (search: string) => void;
}) {
  const searchParams = useSearchParams();
  const search = searchParams.get("search")?.trim() ?? "";

  React.useEffect(() => {
    onSync(search);
  }, [search, onSync]);

  return null;
}

export default function CandidatesPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [query, setQuery] = React.useState<CandidatesQuery>(INITIAL_QUERY);
  const [searchInput, setSearchInput] = React.useState("");
  const [skillInput, setSkillInput] = React.useState("");
  const [result, setResult] = React.useState<CandidateListResponse | null>(
    null
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [pollError, setPollError] = React.useState<string | null>(null);
  const [isPolling, setIsPolling] = React.useState(false);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [actionSuccess, setActionSuccess] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = React.useState(false);
  const [editingCandidate, setEditingCandidate] =
    React.useState<CandidateDetail | null>(null);
  const [loadingEditId, setLoadingEditId] = React.useState<string | null>(null);
  const [candidateToArchive, setCandidateToArchive] =
    React.useState<CandidateSummary | null>(null);
  const [isArchiving, setIsArchiving] = React.useState(false);
  const [archiveError, setArchiveError] = React.useState<string | null>(null);

  const handleUrlSync = React.useCallback((search: string) => {
    if (!search) return;
    setSearchInput(search);
    setQuery((prev) =>
      prev.search === search ? prev : { ...prev, search, page: 1 }
    );
  }, []);

  const [jobs, setJobs] = React.useState<
    Array<{ id: string; title: string }>
  >([]);
  const [isJobsLoading, setIsJobsLoading] = React.useState(true);
  const [jobsError, setJobsError] = React.useState<string | null>(null);
  const [jobsRefreshKey, setJobsRefreshKey] = React.useState(0);

  const requestParams = React.useMemo(
    () => buildCandidateParams(query),
    [query]
  );

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const nextSearch = searchInput.trim();
      const nextSkill = skillInput.trim();
      setQuery((prev) => {
        if (prev.search === nextSearch && prev.skill === nextSkill) {
          return prev;
        }
        return {
          ...prev,
          search: nextSearch,
          skill: nextSkill,
          page: 1,
        };
      });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput, skillInput]);

  const loadJobs = React.useCallback(async (signal?: AbortSignal) => {
    setIsJobsLoading(true);
    setJobsError(null);
    try {
      const response = await jobsApi.list(
        {
          page: 1,
          page_size: 100,
          sort_by: "created_at",
          sort_order: "desc",
        },
        signal
      );
      if (signal?.aborted) return;
      setJobs(
        response.items.map((job) => ({ id: job.id, title: job.title }))
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      if (signal?.aborted) return;
      setJobsError(getReadableErrorMessage(err, "Unable to load jobs."));
    } finally {
      if (!signal?.aborted) setIsJobsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void loadJobs(controller.signal);
    return () => controller.abort();
  }, [loadJobs, jobsRefreshKey]);

  const loadCandidates = React.useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setError(null);
      setPollError(null);
      try {
        const response = await candidatesApi.list(requestParams, signal);
        if (signal?.aborted) return;
        setResult(response);
        if (
          (response.total === 0 && response.page > 1) ||
          (response.total > 0 && response.page > response.total_pages)
        ) {
          setQuery((prev) => ({
            ...prev,
            page:
              response.total === 0
                ? 1
                : Math.max(1, response.total_pages),
          }));
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        setError(getReadableErrorMessage(err, "Unable to load candidates."));
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [requestParams]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadCandidates(controller.signal);
    return () => controller.abort();
  }, [loadCandidates, refreshKey]);

  const hasActiveCandidates = Boolean(
    result?.items.some(isCandidateSummaryActive)
  );

  React.useEffect(() => {
    if (!hasActiveCandidates || isLoading || error) return;

    const controller = new AbortController();
    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      if (cancelled) return;
      setIsPolling(true);
      try {
        const response = await candidatesApi.list(
          requestParams,
          controller.signal
        );
        if (cancelled) return;
        setResult(response);
        setPollError(null);
        if (response.items.some(isCandidateSummaryActive)) {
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
  }, [error, hasActiveCandidates, isLoading, requestParams]);

  const hasActiveFilters = Boolean(
    query.search ||
      query.skill ||
      query.jobId ||
      query.extractionStatus ||
      searchInput.trim() ||
      skillInput.trim()
  );

  const pageItems = result?.items ?? [];
  const extractedOnPage = pageItems.filter(
    (candidate) => candidate.extraction_status === "completed"
  ).length;
  const activeOnPage = pageItems.filter(isCandidateSummaryActive).length;
  const resumesOnPage = pageItems.reduce(
    (total, candidate) => total + candidate.resume_count,
    0
  );
  const pageScopeLabel =
    result && result.total_pages > 0
      ? `Page ${result.page} of ${result.total_pages}`
      : "Current page";

  function triggerRefresh() {
    setRefreshKey((key) => key + 1);
  }

  function clearFilters() {
    setSearchInput("");
    setSkillInput("");
    setQuery((prev) => ({
      ...prev,
      search: "",
      skill: "",
      jobId: "",
      extractionStatus: "",
      page: 1,
    }));
  }

  async function openEditCandidate(candidate: CandidateSummary) {
    setActionError(null);
    setActionSuccess(null);
    setLoadingEditId(candidate.id);
    try {
      const detail = await candidatesApi.get(candidate.id);
      setEditingCandidate(detail);
    } catch (err) {
      setActionError(
        getReadableErrorMessage(err, "Unable to load candidate details for editing.")
      );
    } finally {
      setLoadingEditId(null);
    }
  }

  async function confirmArchiveCandidate() {
    if (!candidateToArchive) return;
    setArchiveError(null);
    setIsArchiving(true);
    try {
      await candidatesApi.archive(candidateToArchive.id);
      const label =
        candidateToArchive.full_name ??
        candidateToArchive.email ??
        "Candidate";
      setCandidateToArchive(null);
      setActionSuccess(`${label} archived.`);
      triggerRefresh();
    } catch (err) {
      setArchiveError(
        getReadableErrorMessage(err, "Unable to archive candidate.")
      );
    } finally {
      setIsArchiving(false);
    }
  }

  return (
    <div className="space-y-6">
      <React.Suspense fallback={null}>
        <CandidatesQuerySync onSync={handleUrlSync} />
      </React.Suspense>

      <PageHeader
        eyebrow="Talent pool"
        title="Candidates"
        description="Search and filter your organization talent pool, track resume extraction readiness, and open full candidate profiles."
        actions={
          <>
            <Button
              size="sm"
              onClick={() => {
                setActionError(null);
                setActionSuccess(null);
                setCreateDialogOpen(true);
              }}
              leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Add candidate
            </Button>
            <Link
              href="/resumes"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              Manage Resumes
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={triggerRefresh}
              disabled={isLoading}
              leftIcon={
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              }
            >
              Refresh
            </Button>
          </>
        }
      />

      {actionSuccess ? (
        <Alert variant="success" onDismiss={() => setActionSuccess(null)}>
          {actionSuccess}
        </Alert>
      ) : null}

      {actionError ? (
        <Alert variant="danger" onDismiss={() => setActionError(null)}>
          {actionError}
        </Alert>
      ) : null}

      {/* Candidate statistics strictly derived from real loaded API response */}
      <section
        aria-label="Candidate statistics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard
          label={hasActiveFilters ? "Matching candidates" : "Total candidates"}
          value={error || !result ? "—" : result.total}
          subtext={
            error
              ? "Unavailable"
              : hasActiveFilters
                ? "Across active filters"
                : "Across your organization"
          }
          icon={<Users className="h-4.5 w-4.5" aria-hidden="true" />}
          isLoading={isLoading && !result}
        />
        <StatCard
          label="Extracted (this page)"
          value={error || !result ? "—" : extractedOnPage}
          subtext={error ? "Unavailable" : pageScopeLabel}
          icon={<CheckCircle2 className="h-4.5 w-4.5" aria-hidden="true" />}
          isLoading={isLoading && !result}
        />
        <StatCard
          label="Active processing"
          value={error || !result ? "—" : activeOnPage}
          subtext={
            error
              ? "Unavailable"
              : activeOnPage > 0
                ? `${pageScopeLabel} · auto-updating`
                : pageScopeLabel
          }
          icon={<Clock className="h-4.5 w-4.5" aria-hidden="true" />}
          isLoading={isLoading && !result}
        />
        <StatCard
          label="Resumes (this page)"
          value={error || !result ? "—" : resumesOnPage}
          subtext={
            error
              ? "Unavailable"
              : `${pageItems.length} visible ${pageItems.length === 1 ? "candidate" : "candidates"}`
          }
          icon={<FileText className="h-4.5 w-4.5" aria-hidden="true" />}
          isLoading={isLoading && !result}
        />
      </section>

      {/* Search & filters */}
      <Card>
        <CardContent className="space-y-4 py-5">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <FormField label="Search candidates" htmlFor="candidates-search">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                  aria-hidden="true"
                />
                <Input
                  id="candidates-search"
                  name="search"
                  type="search"
                  maxLength={320}
                  placeholder="Search by name or email..."
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  className="pl-9"
                />
              </div>
            </FormField>

            <FormField label="Skill" htmlFor="candidates-skill-filter">
              <div className="relative">
                <Sparkles
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                  aria-hidden="true"
                />
                <Input
                  id="candidates-skill-filter"
                  name="skill"
                  type="search"
                  maxLength={100}
                  placeholder="e.g. Python"
                  value={skillInput}
                  onChange={(event) => setSkillInput(event.target.value)}
                  className="pl-9"
                />
              </div>
            </FormField>

            <FormField
              label="Job"
              htmlFor="candidates-job-filter"
              hint={isJobsLoading ? "Loading active jobs..." : undefined}
            >
              <Select
                id="candidates-job-filter"
                name="job_id"
                value={query.jobId}
                onChange={(event) =>
                  setQuery((prev) => ({
                    ...prev,
                    jobId: event.target.value,
                    page: 1,
                  }))
                }
              >
                <option value="">All jobs</option>
                {jobs.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.title}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              label="Extraction status"
              htmlFor="candidates-extraction-filter"
            >
              <Select
                id="candidates-extraction-filter"
                name="extraction_status"
                value={query.extractionStatus}
                onChange={(event) =>
                  setQuery((prev) => ({
                    ...prev,
                    extractionStatus: event.target
                      .value as ExtractionStatus | "",
                    page: 1,
                  }))
                }
              >
                <option value="">All extraction statuses</option>
                {EXTRACTION_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          {jobsError ? (
            <Alert variant="warning" title="Unable to load jobs">
              <p>{jobsError}</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-2 bg-surface"
                onClick={() => setJobsRefreshKey((key) => key + 1)}
              >
                Retry jobs
              </Button>
            </Alert>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/70 pt-3">
            <p className="text-xs text-text-secondary" aria-live="polite">
              {isLoading
                ? "Loading candidates..."
                : error
                  ? "Unable to load candidates"
                  : isPolling
                    ? "Refreshing candidate statuses..."
                    : result
                      ? `${result.total} ${result.total === 1 ? "candidate" : "candidates"} found`
                      : "No candidates"}
            </p>
            {hasActiveFilters ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={clearFilters}
                leftIcon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Clear filters
              </Button>
            ) : (
              <span className="text-[11px] text-text-muted">
                Sorted by newest first
              </span>
            )}
          </div>
        </CardContent>
      </Card>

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

      {error ? (
        <ErrorState
          title="Failed to load candidates"
          description={error}
          onRetry={triggerRefresh}
        />
      ) : isLoading ? (
        <TableContainer aria-busy="true">
          <span role="status" className="sr-only">
            Loading candidates...
          </span>
          <div className="border-b border-border-subtle bg-surface-subtle px-5 py-3">
            <Skeleton className="h-4 w-56" />
          </div>
          <div className="divide-y divide-border-subtle/80">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center"
              >
                <div className="flex flex-1 items-center gap-3">
                  <Skeleton className="h-8 w-8 rounded-full" />
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-44" />
                    <Skeleton className="h-3 w-36" />
                  </div>
                </div>
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-6 w-20 rounded-full" />
                <Skeleton className="h-8 w-24 rounded-[var(--radius-control)]" />
              </div>
            ))}
          </div>
        </TableContainer>
      ) : !result || result.items.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" aria-hidden="true" />}
          title={
            hasActiveFilters
              ? "No candidates match your filters"
              : "No candidates yet"
          }
          description={
            hasActiveFilters
              ? "Try adjusting your search, skill, job, or extraction status filters."
              : "Candidates appear here after resumes are uploaded and extracted for a job."
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Link
                href="/resumes"
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Manage Resumes
              </Link>
            )
          }
        />
      ) : (
        <TableContainer>
          <TableScroll>
            <Table aria-label="Candidates list">
              <TableHeader>
                <TableRow interactive={false}>
                  <TableHead className="min-w-[230px] pl-5">Candidate</TableHead>
                  <TableHead className="min-w-[190px]">Skills</TableHead>
                  <TableHead className="min-w-[110px]">
                    <Tooltip
                      side="bottom"
                      content="Experience history is available on each candidate profile (not returned by the list API)."
                    >
                      <span
                        tabIndex={0}
                        className="cursor-help rounded-sm underline decoration-border-strong decoration-dotted underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)]"
                      >
                        Experience
                      </span>
                    </Tooltip>
                  </TableHead>
                  <TableHead className="min-w-[180px]">Associated job</TableHead>
                  <TableHead className="min-w-[165px]">
                    Resume / extraction
                  </TableHead>
                  <TableHead className="min-w-[115px]">Created</TableHead>
                  <TableHead className="pr-5 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((candidate) => {
                  const displayName =
                    candidate.full_name ?? "Unnamed candidate";
                  const latestResume = candidate.latest_resume;
                  const processingMeta = latestResume
                    ? PROCESSING_STATUS_META[latestResume.processing_status]
                    : null;
                  const extractionMeta =
                    EXTRACTION_STATUS_META[candidate.extraction_status];
                  const visibleSkills = candidate.skills.slice(0, 3);
                  const hiddenSkillCount = Math.max(
                    0,
                    candidate.skills.length - visibleSkills.length
                  );

                  return (
                    <TableRow key={candidate.id}>
                      <TableCell className="pl-5">
                        <div className="flex items-center gap-3">
                          <Avatar
                            value={candidate.full_name ?? candidate.email}
                            size="md"
                          />
                          <div className="min-w-0">
                            <Link
                              href={`/candidates/${candidate.id}`}
                              className="block max-w-[220px] truncate text-sm font-semibold text-text-primary transition-colors hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
                            >
                              {displayName}
                            </Link>
                            <p className="max-w-[220px] truncate text-xs text-text-secondary">
                              {candidate.email ?? "Email not available"}
                            </p>
                            <p className="mt-0.5 text-[11px] text-text-muted tabular-nums">
                              {candidate.resume_count}{" "}
                              {candidate.resume_count === 1
                                ? "resume"
                                : "resumes"}
                            </p>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell>
                        {visibleSkills.length > 0 ? (
                          <div className="flex max-w-[220px] flex-wrap gap-1">
                            {visibleSkills.map((skill) => (
                              <Badge key={skill} size="sm" variant="neutral">
                                {skill}
                              </Badge>
                            ))}
                            {hiddenSkillCount > 0 ? (
                              <Tooltip
                                content={candidate.skills.slice(3).join(", ")}
                              >
                                <Badge size="sm" variant="brand">
                                  +{hiddenSkillCount}
                                </Badge>
                              </Tooltip>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-text-muted">
                            Not extracted
                          </span>
                        )}
                      </TableCell>

                      <TableCell>
                        <span
                          className="text-xs text-text-muted"
                          title="Work experience details are available on the candidate profile."
                        >
                          —
                        </span>
                      </TableCell>

                      <TableCell>
                        {latestResume ? (
                          <div className="min-w-0">
                            <Link
                              href={`/jobs/${latestResume.job_id}`}
                              className="inline-flex max-w-[190px] items-center gap-1.5 text-sm font-medium text-text-body transition-colors hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
                            >
                              <Briefcase
                                className="h-3.5 w-3.5 shrink-0 text-text-muted"
                                aria-hidden="true"
                              />
                              <span className="truncate">
                                {latestResume.job_title}
                              </span>
                            </Link>
                            {latestResume.processed_at ? (
                              <p className="mt-0.5 text-[11px] text-text-muted tabular-nums">
                                Processed {formatDate(latestResume.processed_at)}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-text-muted">
                            No resume
                          </span>
                        )}
                      </TableCell>

                      <TableCell>
                        <div className="flex flex-col items-start gap-1.5">
                          {processingMeta ? (
                            <Badge size="sm" variant={processingMeta.variant} dot>
                              {processingMeta.label}
                            </Badge>
                          ) : null}
                          <Badge size="sm" variant={extractionMeta.variant} dot>
                            {extractionMeta.label}
                          </Badge>
                        </div>
                      </TableCell>

                      <TableCell className="whitespace-nowrap text-xs text-text-secondary tabular-nums">
                        {formatDate(candidate.created_at)}
                      </TableCell>

                      <TableCell className="pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-label={`Edit ${displayName}`}
                            isLoading={loadingEditId === candidate.id}
                            disabled={loadingEditId !== null}
                            onClick={() => void openEditCandidate(candidate)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                          {isAdmin ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`Archive ${displayName}`}
                              onClick={() => {
                                setArchiveError(null);
                                setCandidateToArchive(candidate);
                              }}
                            >
                              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                              Archive
                            </Button>
                          ) : null}
                          <Link
                            href={`/candidates/${candidate.id}`}
                            aria-label={`View candidate profile for ${displayName}`}
                            className={buttonVariants({
                              variant: "outline",
                              size: "sm",
                            })}
                          >
                            View profile
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableScroll>

          <div className="border-t border-border-subtle/70 bg-surface-subtle/50 px-5 py-2 text-[11px] text-text-muted">
            Work experience duration is not included in the candidates list API
            summary; open a candidate profile to review extracted experience,
            education, and certifications.
          </div>

          <Pagination
            page={result.page}
            pageSize={result.page_size}
            total={result.total}
            totalPages={result.total_pages}
            hasNext={result.has_next}
            hasPrevious={result.has_previous}
            itemLabel="candidates"
            isLoading={isLoading}
            onPageChange={(page) =>
              setQuery((prev) => ({ ...prev, page }))
            }
            onPageSizeChange={(pageSize) =>
              setQuery((prev) => ({ ...prev, pageSize, page: 1 }))
            }
          />
        </TableContainer>
      )}

      <CandidateFormDialog
        open={createDialogOpen}
        mode="create"
        onClose={() => setCreateDialogOpen(false)}
        onSaved={(saved) => {
          setActionSuccess(
            `${saved.full_name ?? saved.email ?? "Candidate"} added.`
          );
          triggerRefresh();
        }}
      />

      <CandidateFormDialog
        open={editingCandidate !== null}
        mode="edit"
        candidate={editingCandidate}
        onClose={() => setEditingCandidate(null)}
        onSaved={(saved) => {
          setActionSuccess(
            `${saved.full_name ?? saved.email ?? "Candidate"} updated.`
          );
          triggerRefresh();
        }}
      />

      <ConfirmDialog
        open={candidateToArchive !== null}
        onCancel={() => {
          setCandidateToArchive(null);
          setArchiveError(null);
        }}
        title="Archive candidate?"
        description={`${candidateToArchive?.full_name ?? candidateToArchive?.email ?? "This candidate"} will be archived and hidden from active candidate lists.`}
        confirmLabel="Archive candidate"
        variant="danger"
        isLoading={isArchiving}
        error={archiveError}
        onConfirm={() => void confirmArchiveCandidate()}
      />
    </div>
  );
}
