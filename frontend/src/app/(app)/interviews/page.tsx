"use client";

import * as React from "react";
import Link from "next/link";
import {
  Calendar,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  LayoutList,
  MessageSquare,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { InterviewAgendaView } from "@/components/interviews/interview-agenda-view";
import { InterviewDetailDialog } from "@/components/interviews/interview-detail-dialog";
import { InterviewFeedbackDialog } from "@/components/interviews/interview-feedback-dialog";
import {
  ScheduleInterviewDialog,
  type SimpleOption,
} from "@/components/interviews/schedule-interview-dialog";
import {
  Badge,
  Button,
  Card,
  CardContent,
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
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { candidatesApi, interviewsApi, jobsApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import {
  formatDurationMinutes,
  INTERVIEW_ROUND_LABELS,
  INTERVIEW_ROUND_OPTIONS,
  INTERVIEW_STATUS_META,
  INTERVIEW_STATUS_OPTIONS,
  INTERVIEW_TYPE_LABELS,
  INTERVIEW_TYPE_OPTIONS,
} from "@/lib/interviews/labels";
import type {
  InterviewListParams,
  InterviewListResponse,
  InterviewMemberRead,
  InterviewRead,
  InterviewRound,
  InterviewScope,
  InterviewStatus,
  InterviewType,
} from "@/lib/types/api";
import { cn, formatDateTime } from "@/lib/utils";

const DEFAULT_PAGE_SIZE = 20;
const DEBOUNCE_MS = 200;

interface InterviewsQuery {
  page: number;
  pageSize: number;
  scope: InterviewScope;
  search: string;
  status: InterviewStatus | "";
  round: InterviewRound | "";
  type: InterviewType | "";
  jobId: string;
}

const INITIAL_QUERY: InterviewsQuery = {
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  scope: "all",
  search: "",
  status: "",
  round: "",
  type: "",
  jobId: "",
};

const SCOPE_TABS: Array<{ value: InterviewScope; label: string }> = [
  { value: "all", label: "All interviews" },
  { value: "upcoming", label: "Upcoming" },
  { value: "past", label: "Past" },
];

export default function InterviewsPage() {
  const { user } = useAuth();

  const [query, setQuery] = React.useState<InterviewsQuery>(INITIAL_QUERY);
  const [searchInput, setSearchInput] = React.useState("");
  const [viewMode, setViewMode] = React.useState<"table" | "agenda">("table");
  const [result, setResult] = React.useState<InterviewListResponse | null>(
    null
  );
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);

  // Reference options for scheduling & filtering
  const [jobs, setJobs] = React.useState<SimpleOption[]>([]);
  const [candidates, setCandidates] = React.useState<SimpleOption[]>([]);
  const [members, setMembers] = React.useState<InterviewMemberRead[]>([]);

  // Dialog states
  const [scheduleOpen, setScheduleOpen] = React.useState(false);
  const [editingInterview, setEditingInterview] =
    React.useState<InterviewRead | null>(null);
  const [selectedInterviewId, setSelectedInterviewId] = React.useState<
    string | null
  >(null);
  const [feedbackInterview, setFeedbackInterview] =
    React.useState<InterviewRead | null>(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const nextSearch = searchInput.trim();
      setQuery((prev) =>
        prev.search === nextSearch ? prev : { ...prev, search: nextSearch, page: 1 }
      );
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const requestParams = React.useMemo<InterviewListParams>(() => {
    return {
      page: query.page,
      page_size: query.pageSize,
      scope: query.scope,
      search: query.search || undefined,
      status: query.status || undefined,
      interview_round: query.round || undefined,
      interview_type: query.type || undefined,
      job_id: query.jobId || undefined,
      sort_by: "scheduled_at",
      sort_order: query.scope === "past" ? "desc" : "asc",
    };
  }, [query]);

  const loadInterviews = React.useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await interviewsApi.list(requestParams, signal);
        if (signal?.aborted) return;
        setResult(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        setError(
          getReadableErrorMessage(err, "Unable to load interviews.")
        );
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [requestParams]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadInterviews(controller.signal);
    return () => controller.abort();
  }, [loadInterviews, refreshKey]);

  React.useEffect(() => {
    const controller = new AbortController();
    async function loadOptions() {
      const [jobsRes, candidatesRes, membersRes] = await Promise.allSettled([
        jobsApi.list(
          { page: 1, page_size: 100, sort_by: "created_at", sort_order: "desc" },
          controller.signal
        ),
        candidatesApi.list(
          { page: 1, page_size: 100, sort_by: "created_at", sort_order: "desc" },
          controller.signal
        ),
        interviewsApi.listMembers(controller.signal),
      ]);
      if (controller.signal.aborted) return;
      if (jobsRes.status === "fulfilled") {
        setJobs(
          jobsRes.value.items.map((job) => ({
            id: job.id,
            label: job.title,
          }))
        );
      }
      if (candidatesRes.status === "fulfilled") {
        setCandidates(
          candidatesRes.value.items.map((candidate) => ({
            id: candidate.id,
            label: candidate.full_name ?? candidate.email ?? "Unnamed candidate",
            sublabel: candidate.full_name ? candidate.email : null,
          }))
        );
      }
      if (membersRes.status === "fulfilled") {
        setMembers(membersRes.value);
      }
    }
    void loadOptions();
    return () => controller.abort();
  }, []);

  const hasActiveFilters = Boolean(
    query.search ||
      query.status ||
      query.round ||
      query.type ||
      query.jobId ||
      searchInput.trim()
  );

  const pageItems = result?.items ?? [];
  const scheduledOnPage = pageItems.filter(
    (item) => item.status === "scheduled"
  ).length;
  const completedOnPage = pageItems.filter(
    (item) => item.status === "completed"
  ).length;
  const feedbackOnPage = pageItems.reduce(
    (sum, item) => sum + item.feedback_count,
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
    setQuery((prev) => ({
      ...prev,
      search: "",
      status: "",
      round: "",
      type: "",
      jobId: "",
      page: 1,
    }));
  }

  function openNewSchedule() {
    setEditingInterview(null);
    setScheduleOpen(true);
  }

  function handleReschedule(interview: InterviewRead) {
    setSelectedInterviewId(null);
    setEditingInterview(interview);
    setScheduleOpen(true);
  }

  function handleOpenFeedback(interview: InterviewRead) {
    setFeedbackInterview(interview);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Interviews & Feedback"
        description="Schedule candidate interviews, coordinate interviewers, manage reschedules and cancellations, and capture structured hiring scorecards."
        actions={
          <>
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
            <Button
              size="sm"
              onClick={openNewSchedule}
              leftIcon={
                <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
              }
            >
              Schedule interview
            </Button>
          </>
        }
      />

      {/* Honest real-data statistics */}
      <section
        aria-label="Interview statistics"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard
          label={hasActiveFilters ? "Matching interviews" : "Total interviews"}
          value={error || !result ? "—" : result.total}
          subtext={
            error
              ? "Unavailable"
              : query.scope === "upcoming"
                ? "Upcoming scope"
                : query.scope === "past"
                  ? "Past scope"
                  : "Across your organization"
          }
          icon={<CalendarClock className="h-4.5 w-4.5" aria-hidden="true" />}
          isLoading={isLoading && !result}
        />
        <StatCard
          label="Scheduled (this page)"
          value={error || !result ? "—" : scheduledOnPage}
          subtext={error ? "Unavailable" : pageScopeLabel}
          icon={<Clock className="h-4.5 w-4.5" aria-hidden="true" />}
          isLoading={isLoading && !result}
        />
        <StatCard
          label="Completed (this page)"
          value={error || !result ? "—" : completedOnPage}
          subtext={error ? "Unavailable" : pageScopeLabel}
          icon={<CheckCircle2 className="h-4.5 w-4.5" aria-hidden="true" />}
          isLoading={isLoading && !result}
        />
        <StatCard
          label="Feedback entries"
          value={error || !result ? "—" : feedbackOnPage}
          subtext={error ? "Unavailable" : pageScopeLabel}
          icon={<MessageSquare className="h-4.5 w-4.5" aria-hidden="true" />}
          isLoading={isLoading && !result}
        />
      </section>

      {/* Scope tabs & Table/Agenda switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Interview time scope"
          className="inline-flex rounded-[var(--radius-control)] border border-border-subtle bg-surface p-1 shadow-[var(--shadow-xs)]"
        >
          {SCOPE_TABS.map((tab) => {
            const active = query.scope === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() =>
                  setQuery((prev) => ({
                    ...prev,
                    scope: tab.value,
                    page: 1,
                  }))
                }
                className={cn(
                  "cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-[var(--hl-duration-fast)]",
                  active
                    ? "bg-brand-600 text-white shadow-[var(--shadow-xs)]"
                    : "text-text-body hover:bg-surface-muted hover:text-text-primary"
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="View layout"
          className="inline-flex self-start rounded-[var(--radius-control)] border border-border-subtle bg-surface p-1 shadow-[var(--shadow-xs)] sm:self-auto"
        >
          <button
            type="button"
            aria-pressed={viewMode === "table"}
            onClick={() => setViewMode("table")}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-[var(--hl-duration-fast)]",
              viewMode === "table"
                ? "bg-brand-50 text-brand-700"
                : "text-text-secondary hover:text-text-primary"
            )}
          >
            <LayoutList className="h-3.5 w-3.5" aria-hidden="true" />
            Table
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "agenda"}
            onClick={() => setViewMode("agenda")}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-[var(--hl-duration-fast)]",
              viewMode === "agenda"
                ? "bg-brand-50 text-brand-700"
                : "text-text-secondary hover:text-text-primary"
            )}
          >
            <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
            Agenda
          </button>
        </div>
      </div>

      {/* Filters card */}
      <Card>
        <CardContent className="space-y-4 py-5">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            <FormField
              label="Search interviews"
              htmlFor="interviews-search"
              className="xl:col-span-2"
            >
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                  aria-hidden="true"
                />
                <Input
                  id="interviews-search"
                  type="search"
                  placeholder="Title, candidate, or job..."
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  className="pl-9"
                />
              </div>
            </FormField>

            <FormField label="Status" htmlFor="interviews-status-filter">
              <Select
                id="interviews-status-filter"
                value={query.status}
                onChange={(event) =>
                  setQuery((prev) => ({
                    ...prev,
                    status: event.target.value as InterviewStatus | "",
                    page: 1,
                  }))
                }
              >
                <option value="">All statuses</option>
                {INTERVIEW_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="Round" htmlFor="interviews-round-filter">
              <Select
                id="interviews-round-filter"
                value={query.round}
                onChange={(event) =>
                  setQuery((prev) => ({
                    ...prev,
                    round: event.target.value as InterviewRound | "",
                    page: 1,
                  }))
                }
              >
                <option value="">All rounds</option>
                {INTERVIEW_ROUND_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="Job" htmlFor="interviews-job-filter">
              <Select
                id="interviews-job-filter"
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
                    {job.label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/70 pt-3">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-xs text-text-secondary" aria-live="polite">
                {isLoading
                  ? "Loading interviews..."
                  : error
                    ? "Unable to load interviews"
                    : result
                      ? `${result.total} ${result.total === 1 ? "interview" : "interviews"} found`
                      : "No interviews"}
              </p>
              <label
                htmlFor="interviews-type-filter"
                className="inline-flex items-center gap-1.5 text-xs text-text-secondary"
              >
                Type:
                <select
                  id="interviews-type-filter"
                  name="interview_type"
                  aria-label="Interview type filter"
                  value={query.type}
                  onChange={(event) =>
                    setQuery((prev) => ({
                      ...prev,
                      type: event.target.value as InterviewType | "",
                      page: 1,
                    }))
                  }
                  className="rounded-md border border-border-subtle bg-surface px-2 py-1 text-xs text-text-body focus:border-border-focus focus:outline-none focus:ring-2 focus:ring-[var(--hl-ring-brand)]"
                >
                  <option value="">All types</option>
                  {INTERVIEW_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {hasActiveFilters ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={clearFilters}
                leftIcon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Clear filters
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {/* Main content area */}
      {error ? (
        <ErrorState
          title="Failed to load interviews"
          description={error}
          onRetry={triggerRefresh}
        />
      ) : isLoading ? (
        <TableContainer aria-busy="true">
          <span role="status" className="sr-only">
            Loading interviews...
          </span>
          <div className="space-y-3 p-5">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        </TableContainer>
      ) : !result || result.items.length === 0 ? (
        <EmptyState
          icon={<Calendar className="h-5 w-5" aria-hidden="true" />}
          title={
            hasActiveFilters
              ? "No interviews match your filters"
              : query.scope === "upcoming"
                ? "No upcoming interviews"
                : query.scope === "past"
                  ? "No past interviews"
                  : "No interviews scheduled yet"
          }
          description={
            hasActiveFilters
              ? "Try adjusting your search, status, round, type, or job filter."
              : "Schedule your first interview to coordinate hiring rounds and collect structured feedback."
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={openNewSchedule}
                leftIcon={
                  <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                }
              >
                Schedule interview
              </Button>
            )
          }
        />
      ) : viewMode === "agenda" ? (
        <div className="space-y-4">
          <InterviewAgendaView
            interviews={result.items}
            onSelect={(interview) => setSelectedInterviewId(interview.id)}
          />
          <Card>
            <Pagination
              page={result.page}
              pageSize={result.page_size}
              total={result.total}
              totalPages={result.total_pages}
              hasNext={result.has_next}
              hasPrevious={result.has_previous}
              itemLabel="interviews"
              isLoading={isLoading}
              onPageChange={(page) => setQuery((prev) => ({ ...prev, page }))}
              onPageSizeChange={(pageSize) =>
                setQuery((prev) => ({ ...prev, pageSize, page: 1 }))
              }
            />
          </Card>
        </div>
      ) : (
        <TableContainer>
          <TableScroll>
            <Table aria-label="Interviews list">
              <TableHeader>
                <TableRow interactive={false}>
                  <TableHead className="min-w-[210px] pl-5">Interview</TableHead>
                  <TableHead className="min-w-[180px]">Candidate</TableHead>
                  <TableHead className="min-w-[160px]">Job</TableHead>
                  <TableHead className="min-w-[165px]">Scheduled</TableHead>
                  <TableHead className="min-w-[110px]">Status</TableHead>
                  <TableHead className="min-w-[100px]">Feedback</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((interview) => {
                  const statusMeta = INTERVIEW_STATUS_META[interview.status];
                  return (
                    <TableRow key={interview.id}>
                      <TableCell className="pl-5">
                        <p className="font-semibold text-text-primary">
                          {interview.title}
                        </p>
                        <p className="mt-0.5 text-xs text-text-secondary">
                          {INTERVIEW_ROUND_LABELS[interview.interview_round]} ·{" "}
                          {INTERVIEW_TYPE_LABELS[interview.interview_type]}
                        </p>
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/candidates/${interview.candidate_id}`}
                          className="font-medium text-text-body hover:text-brand-700 hover:underline"
                        >
                          {interview.candidate_name ?? "Unnamed candidate"}
                        </Link>
                        <p className="truncate text-xs text-text-secondary">
                          {interview.candidate_email ?? "Email not extracted"}
                        </p>
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/jobs/${interview.job_id}`}
                          className="text-sm text-text-body hover:text-brand-700 hover:underline"
                        >
                          {interview.job_title}
                        </Link>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <p className="text-xs font-medium text-text-primary tabular-nums">
                          {formatDateTime(interview.scheduled_at)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-text-muted tabular-nums">
                          {formatDurationMinutes(interview.duration_minutes)}
                        </p>
                      </TableCell>
                      <TableCell>
                        <Badge size="sm" variant={statusMeta.variant} dot>
                          {statusMeta.label}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge size="sm" variant="neutral">
                          {interview.feedback_count}
                        </Badge>
                      </TableCell>
                      <TableCell className="pr-5 text-right whitespace-nowrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedInterviewId(interview.id)}
                        >
                          View details
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableScroll>
          <Pagination
            page={result.page}
            pageSize={result.page_size}
            total={result.total}
            totalPages={result.total_pages}
            hasNext={result.has_next}
            hasPrevious={result.has_previous}
            itemLabel="interviews"
            isLoading={isLoading}
            onPageChange={(page) => setQuery((prev) => ({ ...prev, page }))}
            onPageSizeChange={(pageSize) =>
              setQuery((prev) => ({ ...prev, pageSize, page: 1 }))
            }
          />
        </TableContainer>
      )}

      {/* Schedule / Reschedule Dialog */}
      <ScheduleInterviewDialog
        open={scheduleOpen}
        onClose={() => {
          setScheduleOpen(false);
          setEditingInterview(null);
        }}
        onSaved={() => triggerRefresh()}
        editingInterview={editingInterview}
        jobs={jobs}
        candidates={candidates}
        members={members}
      />

      {/* Interview Detail Dialog */}
      <InterviewDetailDialog
        interviewId={selectedInterviewId}
        open={Boolean(selectedInterviewId)}
        currentUserId={user?.id}
        onClose={() => setSelectedInterviewId(null)}
        onReschedule={handleReschedule}
        onSubmitFeedback={handleOpenFeedback}
        onChanged={triggerRefresh}
      />

      {/* Submit Feedback Dialog */}
      <InterviewFeedbackDialog
        open={Boolean(feedbackInterview)}
        interview={feedbackInterview}
        onClose={() => setFeedbackInterview(null)}
        onSubmitted={() => {
          triggerRefresh();
          if (feedbackInterview) {
            setSelectedInterviewId(feedbackInterview.id);
          }
        }}
      />
    </div>
  );
}
