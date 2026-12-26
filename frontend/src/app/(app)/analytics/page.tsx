"use client";

import * as React from "react";
import Link from "next/link";
import {
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { HiringFunnelChart } from "@/components/analytics/hiring-funnel-chart";
import { InterviewAnalyticsCard } from "@/components/analytics/interview-analytics-card";
import { RecruitmentTrendsChart } from "@/components/analytics/recruitment-trends-chart";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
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
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { analyticsApi } from "@/lib/api/services";
import { getJobStatusMeta } from "@/lib/jobs/labels";
import type {
  AnalyticsDateParams,
  AnalyticsGranularity,
  AnalyticsOverviewRead,
  AnalyticsTrendsRead,
  HiringFunnelRead,
  InterviewAnalyticsRead,
  JobPerformanceListResponse,
} from "@/lib/types/api";
import { cn, formatDate } from "@/lib/utils";

type RangePreset = "all" | "30d" | "90d" | "custom";

const PRESET_OPTIONS: Array<{ value: RangePreset; label: string }> = [
  { value: "all", label: "All time" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "custom", label: "Custom range" },
];

function computeDateParams(
  preset: RangePreset,
  customFrom: string,
  customTo: string
): AnalyticsDateParams {
  if (preset === "all") return {};
  if (preset === "custom") {
    return {
      date_from: customFrom
        ? new Date(`${customFrom}T00:00:00.000Z`).toISOString()
        : undefined,
      date_to: customTo
        ? new Date(`${customTo}T23:59:59.999Z`).toISOString()
        : undefined,
    };
  }
  const days = preset === "30d" ? 30 : 90;
  const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return { date_from: from.toISOString() };
}

function fmtPct(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

export default function AnalyticsPage() {
  const [preset, setPreset] = React.useState<RangePreset>("all");
  const [customFrom, setCustomFrom] = React.useState("");
  const [customTo, setCustomTo] = React.useState("");
  const [granularity, setGranularity] =
    React.useState<AnalyticsGranularity>("week");
  const [jobsPage, setJobsPage] = React.useState(1);
  const [jobsStatus, setJobsStatus] = React.useState<"" | "open" | "closed">(
    ""
  );
  const [jobsSearchInput, setJobsSearchInput] = React.useState("");
  const [jobsSearch, setJobsSearch] = React.useState("");
  const jobsSearchRef = React.useRef("");
  const [refreshKey, setRefreshKey] = React.useState(0);

  // Independent widget states so partial failure never hides working analytics
  const [overview, setOverview] =
    React.useState<AnalyticsOverviewRead | null>(null);
  const [overviewLoading, setOverviewLoading] = React.useState(true);
  const [overviewError, setOverviewError] = React.useState<string | null>(null);

  const [funnel, setFunnel] = React.useState<HiringFunnelRead | null>(null);
  const [funnelLoading, setFunnelLoading] = React.useState(true);
  const [funnelError, setFunnelError] = React.useState<string | null>(null);

  const [interviews, setInterviews] =
    React.useState<InterviewAnalyticsRead | null>(null);
  const [interviewsLoading, setInterviewsLoading] = React.useState(true);
  const [interviewsError, setInterviewsError] = React.useState<string | null>(
    null
  );

  const [trends, setTrends] = React.useState<AnalyticsTrendsRead | null>(null);
  const [trendsLoading, setTrendsLoading] = React.useState(true);
  const [trendsError, setTrendsError] = React.useState<string | null>(null);

  const [jobPerf, setJobPerf] =
    React.useState<JobPerformanceListResponse | null>(null);
  const [jobPerfLoading, setJobPerfLoading] = React.useState(true);
  const [jobPerfError, setJobPerfError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = jobsSearchInput.trim();
      if (next === jobsSearchRef.current) return;
      jobsSearchRef.current = next;
      setJobsSearch(next);
      setJobsPage(1);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [jobsSearchInput]);

  const dateParams = React.useMemo(
    () => computeDateParams(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const invalidCustomRange = Boolean(
    preset === "custom" && customFrom && customTo && customFrom > customTo
  );

  const loadCore = React.useCallback(
    async (signal?: AbortSignal) => {
      if (invalidCustomRange) return;
      setOverviewLoading(true);
      setOverviewError(null);
      setFunnelLoading(true);
      setFunnelError(null);
      setInterviewsLoading(true);
      setInterviewsError(null);

      const [ovRes, fnRes, ivRes] = await Promise.allSettled([
        analyticsApi.overview(dateParams, signal),
        analyticsApi.hiringFunnel(dateParams, signal),
        analyticsApi.interviews(dateParams, signal),
      ]);
      if (signal?.aborted) return;

      if (ovRes.status === "fulfilled") setOverview(ovRes.value);
      else if (!(ovRes.reason instanceof DOMException && ovRes.reason.name === "AbortError"))
        setOverviewError(
          getReadableErrorMessage(ovRes.reason, "Unable to load overview.")
        );
      setOverviewLoading(false);

      if (fnRes.status === "fulfilled") setFunnel(fnRes.value);
      else if (!(fnRes.reason instanceof DOMException && fnRes.reason.name === "AbortError"))
        setFunnelError(
          getReadableErrorMessage(fnRes.reason, "Unable to load funnel.")
        );
      setFunnelLoading(false);

      if (ivRes.status === "fulfilled") setInterviews(ivRes.value);
      else if (!(ivRes.reason instanceof DOMException && ivRes.reason.name === "AbortError"))
        setInterviewsError(
          getReadableErrorMessage(
            ivRes.reason,
            "Unable to load interview analytics."
          )
        );
      setInterviewsLoading(false);
    },
    [dateParams, invalidCustomRange]
  );

  const loadTrends = React.useCallback(
    async (signal?: AbortSignal) => {
      if (invalidCustomRange) return;
      setTrendsLoading(true);
      setTrendsError(null);
      try {
        const res = await analyticsApi.trends(
          { ...dateParams, granularity },
          signal
        );
        if (signal?.aborted) return;
        setTrends(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        setTrendsError(
          getReadableErrorMessage(err, "Unable to load recruitment trends.")
        );
      } finally {
        if (!signal?.aborted) setTrendsLoading(false);
      }
    },
    [dateParams, granularity, invalidCustomRange]
  );

  const loadJobPerf = React.useCallback(
    async (signal?: AbortSignal) => {
      if (invalidCustomRange) return;
      setJobPerfLoading(true);
      setJobPerfError(null);
      try {
        const res = await analyticsApi.jobs(
          {
            ...dateParams,
            page: jobsPage,
            page_size: 10,
            status: jobsStatus || undefined,
            search: jobsSearch || undefined,
          },
          signal
        );
        if (signal?.aborted) return;
        setJobPerf(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        setJobPerfError(
          getReadableErrorMessage(err, "Unable to load job performance.")
        );
      } finally {
        if (!signal?.aborted) setJobPerfLoading(false);
      }
    },
    [dateParams, jobsPage, jobsStatus, jobsSearch, invalidCustomRange]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadCore(controller.signal);
    return () => controller.abort();
  }, [loadCore, refreshKey]);

  React.useEffect(() => {
    const controller = new AbortController();
    void loadTrends(controller.signal);
    return () => controller.abort();
  }, [loadTrends, refreshKey]);

  React.useEffect(() => {
    const controller = new AbortController();
    void loadJobPerf(controller.signal);
    return () => controller.abort();
  }, [loadJobPerf, refreshKey]);

  const anyLoading =
    overviewLoading ||
    funnelLoading ||
    interviewsLoading ||
    trendsLoading ||
    jobPerfLoading;

  function triggerRefresh() {
    setRefreshKey((k) => k + 1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Insights & Tools"
        title="Recruitment Analytics"
        description="Track hiring activity across jobs, candidates, interviews, and recruiter feedback."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={triggerRefresh}
            disabled={anyLoading || invalidCustomRange}
            leftIcon={
              <RefreshCw
                className={`h-3.5 w-3.5 ${anyLoading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            }
          >
            Refresh
          </Button>
        }
      />

      {/* Date-range filter bar */}
      <Card>
        <CardContent className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="group"
            aria-label="Date range presets"
            className="inline-flex flex-wrap rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle p-1"
          >
            {PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={preset === opt.value}
                onClick={() => {
                  setPreset(opt.value);
                  setJobsPage(1);
                }}
                className={cn(
                  "cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-[var(--hl-duration-fast)]",
                  preset === opt.value
                    ? "bg-surface text-brand-700 shadow-[var(--shadow-xs)]"
                    : "text-text-secondary hover:text-text-primary"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {preset === "custom" ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label
                htmlFor="analytics-date-from"
                className="flex items-center gap-1.5 text-text-secondary"
              >
                From
                <Input
                  id="analytics-date-from"
                  name="date_from"
                  type="date"
                  aria-label="Start date"
                  value={customFrom}
                  onChange={(e) => {
                    setCustomFrom(e.target.value);
                    setJobsPage(1);
                  }}
                  className="h-9 w-auto text-xs"
                />
              </label>
              <label
                htmlFor="analytics-date-to"
                className="flex items-center gap-1.5 text-text-secondary"
              >
                To
                <Input
                  id="analytics-date-to"
                  name="date_to"
                  type="date"
                  aria-label="End date"
                  value={customTo}
                  onChange={(e) => {
                    setCustomTo(e.target.value);
                    setJobsPage(1);
                  }}
                  className="h-9 w-auto text-xs"
                />
              </label>
            </div>
          ) : (
            <p className="text-xs text-text-muted">
              Archived jobs are excluded from analytics totals.
            </p>
          )}
        </CardContent>
      </Card>

      {invalidCustomRange ? (
        <ErrorState
          title="Invalid date range"
          description="Start date must be on or before end date."
        />
      ) : null}

      {/* Overview KPI row */}
      <section
        aria-label="Recruitment overview metrics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"
      >
        <StatCard
          label="Total Jobs"
          value={overviewError || !overview ? "—" : overview.total_jobs}
          subtext={
            overviewLoading
              ? "Loading..."
              : overview
                ? `${overview.active_jobs} active · ${overview.closed_jobs} closed`
                : "Unavailable"
          }
          isLoading={overviewLoading && !overview}
          icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
        />
        <StatCard
          label="Candidates"
          value={overviewError || !overview ? "—" : overview.total_candidates}
          subtext={
            overviewLoading
              ? "Loading..."
              : overview
                ? `${overview.total_resumes} resumes uploaded`
                : "Unavailable"
          }
          isLoading={overviewLoading && !overview}
          icon={<Users className="h-4 w-4" aria-hidden="true" />}
        />
        <StatCard
          label="Interviews"
          value={overviewError || !overview ? "—" : overview.total_interviews}
          subtext={
            overviewLoading
              ? "Loading..."
              : overview
                ? `${overview.completed_interviews} completed`
                : "Unavailable"
          }
          isLoading={overviewLoading && !overview}
          icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
        />
        <StatCard
          label="Hired"
          value={overviewError || !overview ? "—" : overview.hired_candidates}
          subtext={
            overviewLoading
              ? "Loading..."
              : overview
                ? "Distinct hired candidates"
                : "Unavailable"
          }
          isLoading={overviewLoading && !overview}
          icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
        />
        <StatCard
          label="Avg Time to Hire"
          value={
            overviewError || !overview
              ? "—"
              : overview.avg_time_to_hire_days === null
                ? "N/A"
                : `${overview.avg_time_to_hire_days}d`
          }
          subtext={
            overviewLoading
              ? "Loading..."
              : overview
                ? overview.time_to_hire_sample_size > 0
                  ? `From ${overview.time_to_hire_sample_size} hire ${overview.time_to_hire_sample_size === 1 ? "record" : "records"}`
                  : "No hire records yet"
                : "Unavailable"
          }
          isLoading={overviewLoading && !overview}
          icon={<Clock className="h-4 w-4" aria-hidden="true" />}
        />
      </section>

      {overview?.methodology_note ? (
        <p className="text-[11px] leading-relaxed text-text-muted">
          {overview.methodology_note}
        </p>
      ) : null}

      {/* Hiring Funnel + Interview Analytics */}
      <div className="grid gap-6 xl:grid-cols-2">
        <HiringFunnelChart
          data={funnel}
          isLoading={funnelLoading}
          error={funnelError}
          onRetry={triggerRefresh}
        />
        <InterviewAnalyticsCard
          data={interviews}
          isLoading={interviewsLoading}
          error={interviewsError}
          onRetry={triggerRefresh}
        />
      </div>

      {/* Recruitment Trends */}
      <RecruitmentTrendsChart
        data={trends}
        granularity={granularity}
        onGranularityChange={setGranularity}
        isLoading={trendsLoading}
        error={trendsError}
        onRetry={triggerRefresh}
      />

      {/* Job Performance Table */}
      <Card className="overflow-hidden">
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <CardTitle>Job performance</CardTitle>
              <CardDescription>
                Candidate counts, pipeline progression, and conversion rates per
                active or closed job.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted"
                  aria-hidden="true"
                />
                <Input
                  id="analytics-jobs-search"
                  name="jobs_search"
                  type="search"
                  aria-label="Search job performance"
                  placeholder="Search jobs..."
                  value={jobsSearchInput}
                  onChange={(e) => setJobsSearchInput(e.target.value)}
                  className="h-9 w-48 pl-8 text-xs"
                />
              </div>
              <Select
                id="analytics-jobs-status"
                name="jobs_status"
                aria-label="Job status filter"
                value={jobsStatus}
                onChange={(e) => {
                  setJobsStatus(e.target.value as "" | "open" | "closed");
                  setJobsPage(1);
                }}
                className="h-9 w-32 text-xs"
              >
                <option value="">All statuses</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
              </Select>
            </div>
          </div>
        </CardHeader>

        {jobPerfError ? (
          <CardContent>
            <ErrorState
              title="Could not load job performance"
              description={jobPerfError}
              onRetry={triggerRefresh}
            />
          </CardContent>
        ) : jobPerfLoading ? (
          <CardContent className="space-y-3" aria-busy="true">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </CardContent>
        ) : !jobPerf || jobPerf.items.length === 0 ? (
          <CardContent>
            <EmptyState
              icon={<Briefcase className="h-5 w-5" aria-hidden="true" />}
              title="No jobs found"
              description="No non-archived jobs match the selected filters and date range."
            />
          </CardContent>
        ) : (
          <TableContainer className="rounded-none border-0 shadow-none">
            <TableScroll>
              <Table aria-label="Job performance table">
                <TableHeader>
                  <TableRow interactive={false}>
                    <TableHead className="min-w-[220px] pl-6">Job</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Candidates</TableHead>
                    <TableHead className="text-right">Shortlisted</TableHead>
                    <TableHead className="text-right">Interviewed</TableHead>
                    <TableHead className="text-right">Hired</TableHead>
                    <TableHead className="text-right">Shortlist %</TableHead>
                    <TableHead className="pr-6 text-right">Hire %</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobPerf.items.map((job) => {
                    const statusMeta = getJobStatusMeta(job.status);
                    return (
                      <TableRow key={job.job_id}>
                        <TableCell className="pl-6">
                          <Link
                            href={`/jobs/${job.job_id}`}
                            className="font-semibold text-text-primary hover:text-brand-700 hover:underline"
                          >
                            {job.title}
                          </Link>
                          <p className="mt-0.5 text-xs text-text-secondary">
                            {job.department ? `${job.department} · ` : ""}
                            Created {formatDate(job.created_at)}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Badge size="sm" variant={statusMeta.variant} dot>
                            {statusMeta.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-medium text-text-primary tabular-nums">
                          {job.candidates_count}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {job.shortlisted_count}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {job.interviewed_count}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-success-700 tabular-nums">
                          {job.hired_count}
                        </TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {fmtPct(job.shortlist_rate_pct)}
                        </TableCell>
                        <TableCell className="pr-6 text-right text-xs font-semibold tabular-nums">
                          {fmtPct(job.hire_rate_pct)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableScroll>
            <Pagination
              page={jobPerf.page}
              pageSize={jobPerf.page_size}
              total={jobPerf.total}
              totalPages={jobPerf.total_pages}
              hasNext={jobPerf.has_next}
              hasPrevious={jobPerf.has_previous}
              itemLabel="jobs"
              isLoading={jobPerfLoading}
              onPageChange={setJobsPage}
            />
          </TableContainer>
        )}
      </Card>
    </div>
  );
}
