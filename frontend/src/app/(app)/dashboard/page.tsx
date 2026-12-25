"use client";

import * as React from "react";
import Link from "next/link";
import {
  Archive,
  Briefcase,
  FileUp,
  History,
  Plus,
  RefreshCw,
  Sparkles,
  Users,
} from "lucide-react";
import {
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  StatCard,
} from "@/components/ui";
import { QuickActionsCard } from "@/components/dashboard/quick-actions-card";
import {
  RecruitmentOverviewCard,
  type CandidateBreakdownData,
  type JobBreakdownData,
} from "@/components/dashboard/recruitment-overview-card";
import { RecentCandidatesCard } from "@/components/dashboard/recent-candidates-card";
import { RecentJobsCard } from "@/components/dashboard/recent-jobs-card";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { candidatesApi, jobsApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import type { CandidateSummary, JobRead } from "@/lib/types/api";
import { getFirstName } from "@/lib/utils";

interface JobsWidgetState {
  recent: JobRead[];
  counts: JobBreakdownData;
  isLoading: boolean;
  error: string | null;
}

interface CandidatesWidgetState {
  recent: CandidateSummary[];
  counts: CandidateBreakdownData;
  isLoading: boolean;
  error: string | null;
}

const EMPTY_JOB_COUNTS: JobBreakdownData = {
  open: null,
  closed: null,
  total: null,
};

const EMPTY_CANDIDATE_COUNTS: CandidateBreakdownData = {
  total: null,
  completed: null,
  pending: null,
  processing: null,
  failed: null,
  notStarted: null,
};

function settledTotal<T extends { total: number }>(
  result: PromiseSettledResult<T>
): number | null {
  return result.status === "fulfilled" ? result.value.total : null;
}

function firstRejectionReason(results: PromiseSettledResult<unknown>[]): unknown {
  const rejected = results.find(
    (entry): entry is PromiseRejectedResult => entry.status === "rejected"
  );
  return rejected?.reason;
}

export default function DashboardPage() {
  const { user } = useAuth();

  const [jobsState, setJobsState] = React.useState<JobsWidgetState>({
    recent: [],
    counts: EMPTY_JOB_COUNTS,
    isLoading: true,
    error: null,
  });
  const [candidatesState, setCandidatesState] =
    React.useState<CandidatesWidgetState>({
      recent: [],
      counts: EMPTY_CANDIDATE_COUNTS,
      isLoading: true,
      error: null,
    });

  const jobsRequestIdRef = React.useRef(0);
  const candidatesRequestIdRef = React.useRef(0);
  const jobsAbortRef = React.useRef<AbortController | null>(null);
  const candidatesAbortRef = React.useRef<AbortController | null>(null);

  const loadJobs = React.useCallback(async () => {
    jobsAbortRef.current?.abort();
    const controller = new AbortController();
    jobsAbortRef.current = controller;
    const requestId = ++jobsRequestIdRef.current;

    setJobsState((prev) => ({ ...prev, isLoading: true, error: null }));

    const results = await Promise.allSettled([
      jobsApi.list(
        { page: 1, page_size: 5, sort_by: "updated_at", sort_order: "desc" },
        controller.signal
      ),
      jobsApi.list({ page: 1, page_size: 1, status: "open" }, controller.signal),
      jobsApi.list(
        { page: 1, page_size: 1, status: "closed" },
        controller.signal
      ),
    ]);

    if (controller.signal.aborted || requestId !== jobsRequestIdRef.current) {
      return;
    }

    const [recentRes, openRes, closedRes] = results;
    const allFailed = results.every((r) => r.status === "rejected");

    if (allFailed) {
      const reason = firstRejectionReason(results);
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setJobsState({
        recent: [],
        counts: EMPTY_JOB_COUNTS,
        isLoading: false,
        error: getReadableErrorMessage(
          reason,
          "Unable to load jobs metrics from the API."
        ),
      });
      return;
    }

    setJobsState({
      recent: recentRes.status === "fulfilled" ? recentRes.value.items : [],
      counts: {
        total: settledTotal(recentRes),
        open: settledTotal(openRes),
        closed: settledTotal(closedRes),
      },
      isLoading: false,
      error:
        recentRes.status === "rejected"
          ? getReadableErrorMessage(
              recentRes.reason,
              "Unable to load recent jobs."
            )
          : null,
    });
  }, []);

  const loadCandidates = React.useCallback(async () => {
    candidatesAbortRef.current?.abort();
    const controller = new AbortController();
    candidatesAbortRef.current = controller;
    const requestId = ++candidatesRequestIdRef.current;

    setCandidatesState((prev) => ({ ...prev, isLoading: true, error: null }));

    const results = await Promise.allSettled([
      candidatesApi.list(
        { page: 1, page_size: 5, sort_by: "created_at", sort_order: "desc" },
        controller.signal
      ),
      candidatesApi.list(
        { page: 1, page_size: 1, extraction_status: "completed" },
        controller.signal
      ),
      candidatesApi.list(
        { page: 1, page_size: 1, extraction_status: "pending" },
        controller.signal
      ),
      candidatesApi.list(
        { page: 1, page_size: 1, extraction_status: "processing" },
        controller.signal
      ),
      candidatesApi.list(
        { page: 1, page_size: 1, extraction_status: "failed" },
        controller.signal
      ),
      candidatesApi.list(
        { page: 1, page_size: 1, extraction_status: "not_started" },
        controller.signal
      ),
    ]);

    if (
      controller.signal.aborted ||
      requestId !== candidatesRequestIdRef.current
    ) {
      return;
    }

    const [
      recentRes,
      completedRes,
      pendingRes,
      processingRes,
      failedRes,
      notStartedRes,
    ] = results;
    const allFailed = results.every((r) => r.status === "rejected");

    if (allFailed) {
      const reason = firstRejectionReason(results);
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setCandidatesState({
        recent: [],
        counts: EMPTY_CANDIDATE_COUNTS,
        isLoading: false,
        error: getReadableErrorMessage(
          reason,
          "Unable to load candidate metrics from the API."
        ),
      });
      return;
    }

    setCandidatesState({
      recent: recentRes.status === "fulfilled" ? recentRes.value.items : [],
      counts: {
        total: settledTotal(recentRes),
        completed: settledTotal(completedRes),
        pending: settledTotal(pendingRes),
        processing: settledTotal(processingRes),
        failed: settledTotal(failedRes),
        notStarted: settledTotal(notStartedRes),
      },
      isLoading: false,
      error:
        recentRes.status === "rejected"
          ? getReadableErrorMessage(
              recentRes.reason,
              "Unable to load recent candidates."
            )
          : null,
    });
  }, []);

  const refreshAll = React.useCallback(() => {
    void loadJobs();
    void loadCandidates();
  }, [loadJobs, loadCandidates]);

  React.useEffect(() => {
    refreshAll();
    return () => {
      jobsAbortRef.current?.abort();
      candidatesAbortRef.current?.abort();
    };
  }, [refreshAll]);

  const firstName = getFirstName(user);
  const isRefreshing = jobsState.isLoading || candidatesState.isLoading;

  const metricDisplay = (val: number | null) =>
    val === null ? "Unavailable" : val;

  return (
    <div className="space-y-6">
      {/* Welcome Hero Section */}
      <section
        aria-label="Welcome"
        className="relative overflow-hidden rounded-[var(--radius-card)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)] sm:p-7"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-brand-100/60 blur-3xl"
        />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-brand-600">
              Overview
            </p>
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-text-primary sm:text-[1.75rem]">
              {firstName ? `Welcome, ${firstName}` : "Welcome"}
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-text-secondary">
              Track open roles, review candidate profiles, and move straight
              into explainable matching and hiring decisions.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link href="/jobs/new" className={buttonVariants({ size: "sm" })}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Create Job
            </Link>
            <Link
              href="/candidates"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Browse Candidates
            </Link>
            <Link
              href="/resumes"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              Manage Resumes
            </Link>
            <Button
              variant="ghost"
              size="sm"
              onClick={refreshAll}
              disabled={isRefreshing}
              aria-label="Refresh dashboard"
              leftIcon={
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
              }
            >
              Refresh
            </Button>
          </div>
        </div>
      </section>

      {/* KPI Row (real org-wide backend counts only; never show failures as 0) */}
      <section
        aria-label="Workspace metrics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard
          label="Active Jobs"
          value={metricDisplay(jobsState.counts.open)}
          subtext={
            jobsState.isLoading
              ? "Loading open roles..."
              : jobsState.counts.open === null
                ? "Unable to load open jobs count"
                : "Currently open roles"
          }
          isLoading={jobsState.isLoading}
          icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
        />
        <StatCard
          label="Closed Jobs"
          value={metricDisplay(jobsState.counts.closed)}
          subtext={
            jobsState.isLoading
              ? "Loading closed roles..."
              : jobsState.counts.closed === null
                ? "Unable to load closed jobs count"
                : "Closed roles"
          }
          isLoading={jobsState.isLoading}
          icon={<Archive className="h-4 w-4" aria-hidden="true" />}
        />
        <StatCard
          label="Total Candidates"
          value={metricDisplay(candidatesState.counts.total)}
          subtext={
            candidatesState.isLoading
              ? "Loading candidate total..."
              : candidatesState.counts.total === null
                ? "Unable to load candidate total"
                : "Across all roles"
          }
          isLoading={candidatesState.isLoading}
          icon={<Users className="h-4 w-4" aria-hidden="true" />}
        />
        <StatCard
          label="Extracted Profiles"
          value={metricDisplay(candidatesState.counts.completed)}
          subtext={
            candidatesState.isLoading
              ? "Loading extraction total..."
              : candidatesState.counts.completed === null
                ? "Unable to load extraction total"
                : "Ready for matching"
          }
          isLoading={candidatesState.isLoading}
          icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
        />
      </section>

      {/* Main Content Grid */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Primary Column: Recent Jobs & Recent Candidates */}
        <div className="min-w-0 space-y-6 xl:col-span-8">
          <RecentJobsCard
            jobs={jobsState.recent}
            isLoading={jobsState.isLoading}
            error={jobsState.error}
            onRetry={() => void loadJobs()}
          />
          <RecentCandidatesCard
            candidates={candidatesState.recent}
            isLoading={candidatesState.isLoading}
            error={candidatesState.error}
            onRetry={() => void loadCandidates()}
          />
        </div>

        {/* Secondary Column: Overview, Quick Actions, Honest Activity Note */}
        <div className="min-w-0 space-y-6 xl:col-span-4">
          <RecruitmentOverviewCard
            jobs={jobsState.counts}
            candidates={candidatesState.counts}
            isJobsLoading={jobsState.isLoading}
            isCandidatesLoading={candidatesState.isLoading}
            jobsError={jobsState.error}
            candidatesError={candidatesState.error}
            onRetryJobs={() => void loadJobs()}
            onRetryCandidates={() => void loadCandidates()}
          />

          <QuickActionsCard />

          {/* Honest Recent Activity placeholder — no org-wide history endpoint exists */}
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle>Recent activity</CardTitle>
                  <CardDescription>
                    Organization-wide recruiter activity feed.
                  </CardDescription>
                </div>
                <Badge size="sm" variant="neutral">
                  Unavailable
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-start gap-3 rounded-[var(--radius-control)] border border-dashed border-border-strong bg-surface-subtle p-3.5 text-xs leading-relaxed text-text-secondary">
                <History
                  className="mt-0.5 h-4 w-4 shrink-0 text-text-muted"
                  aria-hidden="true"
                />
                <p>
                  The backend records immutable transition history per job and
                  candidate rather than an organization-wide feed. Open any{" "}
                  <Link
                    href="/candidates"
                    className="font-semibold text-brand-600 hover:underline"
                  >
                    candidate profile
                  </Link>{" "}
                  or{" "}
                  <Link
                    href="/shortlists"
                    className="font-semibold text-brand-600 hover:underline"
                  >
                    job shortlist
                  </Link>{" "}
                  to inspect verified decision history.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
