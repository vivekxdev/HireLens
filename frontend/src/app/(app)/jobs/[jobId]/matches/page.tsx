"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Columns2,
  ExternalLink,
  Eye,
  FileText,
  Info,
  RefreshCw,
  SearchX,
  User,
  Users,
} from "lucide-react";
import {
  Badge,
  Breadcrumbs,
  Button,
  buttonVariants,
  Card,
  CardContent,
  Checkbox,
  EmptyState,
  ErrorState,
  Input,
  Label,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
} from "@/components/ui";
import { CandidateComparisonDialog } from "@/components/matches/candidate-comparison-dialog";
import { MatchDetailDialog } from "@/components/matches/match-detail-dialog";
import { MatchScoreIndicator } from "@/components/matches/match-score-indicator";
import { MatchStatusBadge } from "@/components/matches/match-status-badge";
import {
  CertificationsSummary,
  EducationSummary,
  ExperienceSummary,
} from "@/components/matches/signal-summaries";
import { SkillEvidence } from "@/components/matches/skill-evidence";
import { ConfiguredWeightsCard } from "@/components/matches/weights-summary";
import { ShortlistPanel } from "@/components/workflow/shortlist-panel";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { matchesApi } from "@/lib/api/services";
import { formatExperienceRange } from "@/lib/jobs/labels";
import {
  formatOptionalRatio,
  getCandidateProfileHref,
  getMatchDisplayName,
  getMatchSortLabel,
  getResumeHref,
  getUnavailableMatchExplanation,
  MATCH_STATUS_FILTER_OPTIONS,
  type MatchSortField,
  type MatchSortOrder,
  type MatchStatusFilter,
} from "@/lib/matches/labels";
import type { CandidateMatchRead, JobMatchListResponse } from "@/lib/types/api";

const PAGE_SIZE = 20;
const MAX_COMPARISON_CANDIDATES = 3;

function MatchesTabSync({
  onSync,
}: {
  onSync: (tab: "matches" | "shortlist") => void;
}) {
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  React.useEffect(() => {
    if (rawTab === "shortlist") onSync("shortlist");
  }, [rawTab, onSync]);
  return null;
}

export default function JobMatchesPage() {
  const params = useParams<{ jobId: string }>();
  const jobId = typeof params.jobId === "string" ? params.jobId : "";

  const [page, setPage] = React.useState(1);
  const [minScoreInput, setMinScoreInput] = React.useState("");
  const [appliedMinScore, setAppliedMinScore] = React.useState<
    number | undefined
  >(undefined);
  const [minScoreError, setMinScoreError] = React.useState<string | null>(null);
  const [sortBy, setSortBy] = React.useState<MatchSortField>("score");
  const [sortOrder, setSortOrder] = React.useState<MatchSortOrder>("desc");
  const [statusFilter, setStatusFilter] =
    React.useState<MatchStatusFilter>("all");

  const [data, setData] = React.useState<JobMatchListResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notFound, setNotFound] = React.useState(false);
  const [refreshKey, setRefreshKey] = React.useState(0);

  const [selectedMatch, setSelectedMatch] =
    React.useState<CandidateMatchRead | null>(null);
  const [compareIds, setCompareIds] = React.useState<string[]>([]);
  const [compareOpen, setCompareOpen] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<"matches" | "shortlist">(
    "matches"
  );
  const [shortlistRefreshSignal, setShortlistRefreshSignal] = React.useState(0);

  const loadMatches = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!jobId) {
        setNotFound(true);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setError(null);
      setNotFound(false);
      try {
        const response = await matchesApi.listForJob(
          jobId,
          {
            page,
            page_size: PAGE_SIZE,
            min_score: appliedMinScore,
            sort_by: sortBy,
            sort_order: sortOrder,
          },
          signal
        );
        if (signal?.aborted) return;
        setData(response);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        if (err instanceof ApiError && err.isNotFound) {
          setNotFound(true);
          setData(null);
        } else {
          setError(
            getReadableErrorMessage(
              err,
              "Unable to load matched candidates. Please try again."
            )
          );
        }
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [jobId, page, appliedMinScore, sortBy, sortOrder]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadMatches(controller.signal);
    return () => controller.abort();
  }, [loadMatches, refreshKey]);

  // Keep comparison selection strictly tied to currently loaded matching results.
  React.useEffect(() => {
    if (!data) {
      setCompareIds([]);
      setCompareOpen(false);
      return;
    }
    const loadedIds = new Set(data.items.map((item) => item.candidate_id));
    setCompareIds((prev) => {
      const next = prev.filter((id) => loadedIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [data]);

  const visibleItems = React.useMemo(() => {
    if (!data) return [];
    if (statusFilter === "all") return data.items;
    return data.items.filter((item) => item.match_status === statusFilter);
  }, [data, statusFilter]);

  const comparedCandidates = React.useMemo(() => {
    if (!data) return [];
    const byId = new Map(
      data.items.map((item) => [item.candidate_id, item])
    );
    return compareIds
      .map((id) => byId.get(id))
      .filter((item): item is CandidateMatchRead => Boolean(item));
  }, [data, compareIds]);

  React.useEffect(() => {
    if (compareOpen && comparedCandidates.length < 2) {
      setCompareOpen(false);
    }
  }, [compareOpen, comparedCandidates.length]);

  function handleApplyMinScore(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = minScoreInput.trim();
    if (trimmed === "") {
      setMinScoreError(null);
      setAppliedMinScore(undefined);
      setPage(1);
      setCompareIds([]);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setMinScoreError("Enter a number between 0 and 100.");
      return;
    }
    setMinScoreError(null);
    setAppliedMinScore(parsed);
    setPage(1);
    setCompareIds([]);
  }

  function handleSortChange(value: string) {
    const [nextBy, nextOrder] = value.split(":") as [
      MatchSortField,
      MatchSortOrder,
    ];
    setSortBy(nextBy);
    setSortOrder(nextOrder);
    setPage(1);
    setCompareIds([]);
  }

  function handleClearFilters() {
    setMinScoreInput("");
    setAppliedMinScore(undefined);
    setMinScoreError(null);
    setSortBy("score");
    setSortOrder("desc");
    setStatusFilter("all");
    setPage(1);
    setCompareIds([]);
  }

  function toggleCompareCandidate(candidateId: string) {
    setCompareIds((prev) => {
      if (prev.includes(candidateId)) {
        return prev.filter((id) => id !== candidateId);
      }
      if (prev.length >= MAX_COMPARISON_CANDIDATES) {
        return prev;
      }
      return [...prev, candidateId];
    });
  }

  function handlePageChange(nextPage: number) {
    setPage(nextPage);
    setCompareIds([]);
    setCompareOpen(false);
  }

  const jobTitle = data?.job.title;
  const hasActiveServerFilter = appliedMinScore !== undefined;
  const hasAnyActiveFilter =
    hasActiveServerFilter ||
    statusFilter !== "all" ||
    sortBy !== "score" ||
    sortOrder !== "desc";

  const breadcrumbItems = [
    { label: "Jobs", href: "/jobs" },
    jobTitle
      ? { label: jobTitle, href: `/jobs/${jobId}` }
      : { label: "Job", href: `/jobs/${jobId}` },
    { label: "Matched candidates" },
  ];

  return (
    <div className="space-y-6">
      <React.Suspense fallback={null}>
        <MatchesTabSync onSync={setActiveTab} />
      </React.Suspense>
      <Breadcrumbs items={breadcrumbItems} />

      <PageHeader
        eyebrow="Explainable Matching"
        title="Matched candidates"
        description={
          data?.job
            ? `Ranked candidates for ${data.job.title} · Experience range: ${formatExperienceRange(
                data.job.experience_min,
                data.job.experience_max
              )}.`
            : "Deterministic weighted evaluation against this job's requirements."
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRefreshKey((key) => key + 1)}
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
            <Link
              href={`/jobs/${jobId}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to job
            </Link>
          </>
        }
      />

      {/* Decision support disclaimer */}
      <div className="flex items-start gap-2.5 rounded-[var(--radius-card)] border border-info-200 bg-info-50/70 px-4 py-3 text-xs text-info-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-info-600" aria-hidden="true" />
        <p className="leading-relaxed">
          <span className="font-semibold">Decision support only:</span> Match
          scores summarize deterministic evidence from extracted resumes and job
          requirements. No candidates are automatically rejected or advanced —
          recruiters make all hiring decisions.
        </p>
      </div>

      {/* Configured weights from backend envelope */}
      {activeTab === "matches" && data?.configured_weights ? (
        <ConfiguredWeightsCard weights={data.configured_weights} />
      ) : null}

      {/* View tabs: Matched candidates vs Shortlisted pipeline */}
      {!notFound ? (
        <div
          role="tablist"
          aria-label="Matching views"
          className="inline-flex rounded-[var(--radius-control)] border border-border-subtle bg-surface p-1 shadow-[var(--shadow-xs)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "matches"}
            onClick={() => setActiveTab("matches")}
            className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "matches"
                ? "bg-brand-600 text-white shadow-xs"
                : "text-text-body hover:bg-surface-muted hover:text-text-primary"
            }`}
          >
            Matched candidates
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "shortlist"}
            onClick={() => setActiveTab("shortlist")}
            className={`cursor-pointer rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "shortlist"
                ? "bg-brand-600 text-white shadow-xs"
                : "text-text-body hover:bg-surface-muted hover:text-text-primary"
            }`}
          >
            Shortlisted
          </button>
        </div>
      ) : null}

      {activeTab === "shortlist" && !notFound ? (
        <ShortlistPanel
          jobId={jobId}
          refreshSignal={shortlistRefreshSignal}
          onWorkflowChanged={() => setRefreshKey((key) => key + 1)}
        />
      ) : null}

      {/* Filters & Sorting */}
      {activeTab === "matches" && !notFound ? (
        <Card>
          <CardContent className="space-y-4 py-4">
            <div className="grid gap-4 lg:grid-cols-12 lg:items-end">
              {/* Server-side min_score */}
              <form
                onSubmit={handleApplyMinScore}
                noValidate
                className="space-y-1.5 lg:col-span-4"
              >
                <Label htmlFor="match-min-score" className="text-xs">
                  Minimum score (0–100)
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="match-min-score"
                    type="number"
                    min={0}
                    max={100}
                    step="1"
                    placeholder="e.g. 60"
                    value={minScoreInput}
                    onChange={(event) => {
                      setMinScoreInput(event.target.value);
                      if (minScoreError) setMinScoreError(null);
                    }}
                    hasError={Boolean(minScoreError)}
                    aria-describedby={
                      minScoreError
                        ? "match-min-score-error"
                        : "match-min-score-hint"
                    }
                    className="h-9 text-sm"
                  />
                  <Button type="submit" variant="outline" size="sm" className="h-9 px-3">
                    Apply
                  </Button>
                </div>
                {minScoreError ? (
                  <p
                    id="match-min-score-error"
                    role="alert"
                    className="text-[11px] font-medium text-danger-600"
                  >
                    {minScoreError}
                  </p>
                ) : (
                  <p
                    id="match-min-score-hint"
                    className="text-[11px] text-text-secondary"
                  >
                    Server filter; excludes candidates without a score.
                  </p>
                )}
              </form>

              {/* Server-side sort */}
              <div className="space-y-1.5 lg:col-span-4">
                <Label htmlFor="match-sort" className="text-xs">
                  Sort results
                </Label>
                <Select
                  id="match-sort"
                  value={`${sortBy}:${sortOrder}`}
                  onChange={(event) => handleSortChange(event.target.value)}
                  className="h-9 text-sm"
                >
                  <option value="score:desc">
                    {getMatchSortLabel("score", "desc")}
                  </option>
                  <option value="score:asc">
                    {getMatchSortLabel("score", "asc")}
                  </option>
                  <option value="created_at:desc">
                    {getMatchSortLabel("created_at", "desc")}
                  </option>
                  <option value="created_at:asc">
                    {getMatchSortLabel("created_at", "asc")}
                  </option>
                </Select>
                <p className="text-[11px] text-text-secondary">
                  Server sort; unscored candidates always appear last by score.
                </p>
              </div>

              {/* Client-side current-page status filter */}
              <div className="space-y-1.5 lg:col-span-4">
                <Label htmlFor="match-status-filter" className="text-xs">
                  Match status{" "}
                  <span className="font-normal text-text-secondary">
                    (current page only)
                  </span>
                </Label>
                <Select
                  id="match-status-filter"
                  value={statusFilter}
                  onChange={(event) =>
                    setStatusFilter(event.target.value as MatchStatusFilter)
                  }
                  className="h-9 text-sm"
                >
                  {MATCH_STATUS_FILTER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
                <p className="text-[11px] text-text-secondary">
                  Filters only the candidates loaded on this page.
                </p>
              </div>
            </div>

            {hasAnyActiveFilter || (data && statusFilter !== "all") ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/70 pt-3 text-xs text-text-body">
                <div className="flex flex-wrap items-center gap-2">
                  {appliedMinScore !== undefined ? (
                    <Badge variant="brand">
                      Min score ≥ {appliedMinScore}%
                    </Badge>
                  ) : null}
                  {statusFilter !== "all" && data ? (
                    <Badge variant="neutral">
                      Showing {visibleItems.length} of {data.items.length} on
                      this page
                    </Badge>
                  ) : null}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleClearFilters}
                >
                  Reset filters
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Comparison selection bar */}
      {activeTab === "matches" && comparedCandidates.length > 0 ? (
        <div
          role="region"
          aria-label="Candidate comparison selection"
          className="flex flex-col gap-3 rounded-xl border border-brand-200 bg-brand-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs text-brand-900">
            <Columns2 className="h-4 w-4 text-brand-600" aria-hidden="true" />
            <span className="font-semibold">
              {comparedCandidates.length} of {MAX_COMPARISON_CANDIDATES}{" "}
              selected for comparison
            </span>
            {comparedCandidates.length < 2 ? (
              <span className="text-brand-700">
                (select at least 2 candidates on this page)
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              disabled={comparedCandidates.length < 2}
              onClick={() => setCompareOpen(true)}
              leftIcon={<Columns2 className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Compare ({comparedCandidates.length})
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setCompareIds([])}
            >
              Clear selection
            </Button>
          </div>
        </div>
      ) : null}

      {/* Main state rendering */}
      {activeTab === "shortlist" ? null : notFound ? (
        <EmptyState
          icon={<SearchX className="h-5 w-5" aria-hidden="true" />}
          title="Job not found"
          description="This job posting may have been archived or does not belong to your organization."
          action={
            <Link
              href="/jobs"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Browse jobs
            </Link>
          }
        />
      ) : error ? (
        <ErrorState
          title="Failed to load matched candidates"
          description={error}
          onRetry={() => setRefreshKey((key) => key + 1)}
          action={
            <Link
              href={`/jobs/${jobId}`}
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Back to job
            </Link>
          }
        />
      ) : isLoading ? (
        <div
          aria-busy="true"
          className="overflow-hidden rounded-[var(--radius-card)] border border-border-subtle bg-surface shadow-[var(--shadow-card)]"
        >
          <span role="status" className="sr-only">
            Loading matched candidates...
          </span>
          <div className="divide-y divide-border-subtle/80">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="space-y-4 px-6 py-5">
                <div className="flex items-center gap-4">
                  <Skeleton className="h-14 w-14 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-3 w-36" />
                  </div>
                  <Skeleton className="h-6 w-24 rounded-full" />
                </div>
                <Skeleton className="h-10 w-full" />
              </div>
            ))}
          </div>
        </div>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" aria-hidden="true" />}
          title={
            hasActiveServerFilter
              ? "No candidates meet the minimum score"
              : "No matched candidates yet"
          }
          description={
            hasActiveServerFilter
              ? `No candidates scored at least ${appliedMinScore}% for this job. Candidates without a score are excluded when a minimum score filter is active.`
              : "Upload resumes for this job and wait for extraction to complete. Matching results will appear here automatically."
          }
          action={
            hasActiveServerFilter ? (
              <Button variant="outline" size="sm" onClick={handleClearFilters}>
                Reset filters
              </Button>
            ) : (
              <Link
                href={`/jobs/${jobId}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Back to job
              </Link>
            )
          }
        />
      ) : visibleItems.length === 0 ? (
        <Card className="overflow-hidden">
          <CardContent className="p-6">
            <EmptyState
              icon={<SearchX className="h-5 w-5" aria-hidden="true" />}
              title="No candidates match this status on the current page"
              description="The status filter applies only to the candidates loaded on this page. Reset the filter or check another page."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setStatusFilter("all")}
                >
                  Show all on page
                </Button>
              }
            />
          </CardContent>
          <Pagination
            page={data.page}
            pageSize={data.page_size}
            total={data.total}
            totalPages={data.total_pages}
            hasNext={data.has_next}
            hasPrevious={data.has_previous}
            itemLabel="candidates"
            isLoading={isLoading}
            onPageChange={handlePageChange}
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <ul className="divide-y divide-border-subtle/70">
              {visibleItems.map((match) => {
                const displayName = getMatchDisplayName(match);
                const profileHref = getCandidateProfileHref(match.candidate_id);
                const resumeHref = getResumeHref(match.resume_id);
                const isSelected = compareIds.includes(match.candidate_id);
                const compareDisabled =
                  !isSelected &&
                  compareIds.length >= MAX_COMPARISON_CANDIDATES;
                const requiredEvaluated =
                  match.signals?.required_skills.status !== "not_evaluated";
                const preferredEvaluated =
                  match.signals?.preferred_skills.status !== "not_evaluated";

                return (
                  <li
                    key={match.candidate_id}
                    className={`space-y-4 px-4 py-5 transition-colors sm:px-6 ${
                      isSelected ? "bg-brand-50/30" : "hover:bg-surface-subtle/60"
                    }`}
                  >
                    {/* Header row */}
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="flex min-w-0 items-start gap-3.5">
                        <div className="pt-4">
                          <Checkbox
                            id={`compare-candidate-${match.candidate_id}`}
                            name="compare_candidates"
                            checked={isSelected}
                            disabled={compareDisabled}
                            onChange={() =>
                              toggleCompareCandidate(match.candidate_id)
                            }
                            aria-label={`Select ${displayName} for comparison`}
                          />
                        </div>

                        <MatchScoreIndicator
                          score={match.overall_score}
                          size="sm"
                        />

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-text-primary">
                              {displayName}
                            </p>
                            <MatchStatusBadge status={match.match_status} />
                          </div>
                          <p className="truncate text-xs text-text-secondary">
                            {match.email ?? "Email not extracted"}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-text-body">
                            <span className="rounded bg-surface-muted px-2 py-0.5 font-medium tabular-nums">
                              Required coverage:{" "}
                              {formatOptionalRatio(
                                match.required_skill_coverage
                              )}
                            </span>
                            <span className="rounded bg-surface-muted px-2 py-0.5 font-medium tabular-nums">
                              Evidence completeness:{" "}
                              {formatOptionalRatio(match.evidence_completeness)}
                            </span>
                            {match.missing_or_insufficient_evidence.length >
                            0 ? (
                              <span className="inline-flex items-center gap-1 rounded bg-warning-50 px-2 py-0.5 font-medium text-warning-800 ring-1 ring-inset ring-warning-200">
                                <AlertTriangle
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                {match.missing_or_insufficient_evidence.length}{" "}
                                evidence{" "}
                                {match.missing_or_insufficient_evidence
                                  .length === 1
                                  ? "note"
                                  : "notes"}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2 pl-7 lg:pl-0">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedMatch(match)}
                          leftIcon={
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          }
                        >
                          View explanation
                        </Button>
                        {profileHref ? (
                          <Link
                            href={profileHref}
                            className={buttonVariants({
                              variant: "ghost",
                              size: "sm",
                            })}
                          >
                            <User className="h-3.5 w-3.5" aria-hidden="true" />
                            Profile
                            <ExternalLink
                              className="h-3 w-3 opacity-60"
                              aria-hidden="true"
                            />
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
                            <FileText
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Resume
                          </Link>
                        ) : null}
                      </div>
                    </div>

                    {/* Readiness / unavailable explanation when unscored */}
                    {match.overall_score === null && !match.signals ? (
                      <div className="rounded-[var(--radius-control)] border border-warning-200 bg-warning-50/70 px-3.5 py-2.5 text-xs text-warning-900">
                        {getUnavailableMatchExplanation(match)}
                      </div>
                    ) : null}

                    {/* Skills evidence summary */}
                    <SkillEvidence
                      matchedRequired={match.matched_required_skills}
                      missingRequired={match.missing_required_skills}
                      matchedPreferred={match.matched_preferred_skills}
                      requiredEvaluated={requiredEvaluated}
                      preferredEvaluated={preferredEvaluated}
                    />

                    {/* Qualification summaries when signals exist */}
                    {match.signals ? (
                      <div className="grid gap-3 rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle/70 p-3 md:grid-cols-3">
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                            Experience
                          </p>
                          <ExperienceSummary
                            signal={match.signals.relevant_experience}
                          />
                        </div>
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                            Education
                          </p>
                          <EducationSummary signal={match.signals.education} />
                        </div>
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                            Certifications
                          </p>
                          <CertificationsSummary
                            signal={match.signals.certifications}
                          />
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <Pagination
              page={data.page}
              pageSize={data.page_size}
              total={data.total}
              totalPages={data.total_pages}
              hasNext={data.has_next}
              hasPrevious={data.has_previous}
              itemLabel="candidates"
              isLoading={isLoading}
              onPageChange={handlePageChange}
            />
          </CardContent>
        </Card>
      )}

      <MatchDetailDialog
        jobId={jobId}
        jobTitle={data?.job.title}
        match={selectedMatch}
        open={Boolean(selectedMatch)}
        onClose={() => setSelectedMatch(null)}
        onWorkflowChanged={() => {
          setShortlistRefreshSignal((signal) => signal + 1);
          setRefreshKey((key) => key + 1);
        }}
      />

      <CandidateComparisonDialog
        candidates={comparedCandidates}
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        onRemove={(candidateId) =>
          setCompareIds((prev) => prev.filter((id) => id !== candidateId))
        }
      />
    </div>
  );
}
