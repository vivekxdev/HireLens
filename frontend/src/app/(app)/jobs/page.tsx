"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Archive,
  Briefcase,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  Badge,
  Button,
  buttonVariants,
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
} from "@/components/ui";
import { ArchiveJobDialog } from "@/components/jobs/archive-job-dialog";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { jobsApi } from "@/lib/api/services";
import {
  formatEmploymentType,
  formatExperienceRange,
  getJobStatusMeta,
  JOB_SORT_ORDER_OPTIONS,
  JOB_SORT_OPTIONS,
  JOB_STATUS_OPTIONS,
  type JobSortField,
  type SortOrder,
} from "@/lib/jobs/labels";
import type {
  JobListResponse,
  JobRead,
  JobStatus,
} from "@/lib/types/api";
import { formatDate } from "@/lib/utils";

const DEFAULT_PAGE_SIZE = 20;
const DEBOUNCE_MS = 200;
const ROW_GRID =
  "md:grid-cols-[minmax(0,2.4fr)_minmax(0,1.3fr)_minmax(0,1fr)_6.5rem_8rem_9.5rem]";

interface JobsQuery {
  page: number;
  pageSize: number;
  search: string;
  department: string;
  status: JobStatus | "";
  sortBy: JobSortField;
  sortOrder: SortOrder;
}

const INITIAL_QUERY: JobsQuery = {
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  search: "",
  department: "",
  status: "",
  sortBy: "created_at",
  sortOrder: "desc",
};

function parseUrlJobParams(searchParams: URLSearchParams): {
  status: JobStatus | "";
  search: string;
} {
  const rawStatus = searchParams.get("status");
  const status: JobStatus | "" =
    rawStatus === "open" || rawStatus === "closed" ? rawStatus : "";
  const search = searchParams.get("search")?.trim() ?? "";
  return { status, search };
}

function JobsPageContent() {
  const searchParams = useSearchParams();
  const initialUrlParams = parseUrlJobParams(searchParams);

  const [query, setQuery] = React.useState<JobsQuery>(() => ({
    ...INITIAL_QUERY,
    status: initialUrlParams.status,
    search: initialUrlParams.search,
  }));
  const [searchInput, setSearchInput] = React.useState(
    () => initialUrlParams.search
  );
  const [departmentInput, setDepartmentInput] = React.useState("");
  const [result, setResult] = React.useState<JobListResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [archiveTarget, setArchiveTarget] = React.useState<JobRead | null>(
    null
  );
  const lastUrlParamsRef = React.useRef(initialUrlParams);

  React.useEffect(() => {
    const nextUrlParams = parseUrlJobParams(searchParams);
    const prev = lastUrlParamsRef.current;
    if (
      prev.status === nextUrlParams.status &&
      prev.search === nextUrlParams.search
    ) {
      return;
    }
    lastUrlParamsRef.current = nextUrlParams;
    if (!nextUrlParams.status && !nextUrlParams.search) return;
    setSearchInput(nextUrlParams.search);
    setQuery((current) =>
      current.status === nextUrlParams.status &&
      current.search === nextUrlParams.search
        ? current
        : {
            ...current,
            status: nextUrlParams.status,
            search: nextUrlParams.search,
            page: 1,
          }
    );
  }, [searchParams]);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const nextSearch = searchInput.trim();
      const nextDepartment = departmentInput.trim();
      setQuery((prev) => {
        if (
          prev.search === nextSearch &&
          prev.department === nextDepartment
        ) {
          return prev;
        }
        return {
          ...prev,
          search: nextSearch,
          department: nextDepartment,
          page: 1,
        };
      });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput, departmentInput]);

  const loadJobs = React.useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setError(null);
      try {
        const response = await jobsApi.list(
          {
            page: query.page,
            page_size: query.pageSize,
            search: query.search || undefined,
            department: query.department || undefined,
            status: query.status || undefined,
            sort_by: query.sortBy,
            sort_order: query.sortOrder,
          },
          signal
        );
        if (signal?.aborted) return;
        setResult(response);
        if (
          (response.total === 0 && response.page > 1) ||
          (response.total > 0 && response.page > response.total_pages)
        ) {
          setQuery((prev) => ({
            ...prev,
            page: response.total === 0 ? 1 : Math.max(1, response.total_pages),
          }));
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        setError(getReadableErrorMessage(err, "Unable to load jobs."));
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [query]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadJobs(controller.signal);
    return () => controller.abort();
  }, [loadJobs, refreshKey]);

  const hasActiveFilters = Boolean(
    query.search ||
      query.department ||
      query.status ||
      searchInput.trim() ||
      departmentInput.trim()
  );

  function clearFilters() {
    setSearchInput("");
    setDepartmentInput("");
    setQuery((prev) => ({
      ...prev,
      search: "",
      department: "",
      status: "",
      page: 1,
    }));
  }

  function triggerRefresh() {
    setRefreshKey((key) => key + 1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Requisitions"
        title={
          query.status === "open"
            ? "Active Jobs"
            : query.status === "closed"
              ? "Closed Jobs"
              : "Jobs"
        }
        description={
          query.status === "closed"
            ? "Closed non-archived job postings. Soft-archived jobs are excluded by the backend API."
            : "Manage job postings, requirements, and hiring status across your organization."
        }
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
            <Link
              href="/jobs/new"
              className={buttonVariants({ size: "sm" })}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New job
            </Link>
          </>
        }
      />

      {/* Quick view tabs synced with status filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Job status views"
          className="inline-flex rounded-[var(--radius-control)] border border-border-subtle bg-surface p-1 shadow-[var(--shadow-xs)]"
        >
          {(
            [
              { value: "", label: "All Jobs" },
              { value: "open", label: "Active Jobs" },
              { value: "closed", label: "Closed Jobs" },
            ] as const
          ).map((tab) => {
            const active = query.status === tab.value;
            return (
              <button
                key={tab.label}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() =>
                  setQuery((prev) => ({
                    ...prev,
                    status: tab.value,
                    page: 1,
                  }))
                }
                className={`cursor-pointer rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors duration-[var(--hl-duration-fast)] ${
                  active
                    ? "bg-brand-600 text-white shadow-[var(--shadow-xs)]"
                    : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-text-muted">
          Soft-archived jobs are excluded by the API and do not appear here.
        </p>
      </div>

      <Card>
        <CardContent className="space-y-4 py-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <FormField
              label="Search jobs"
              htmlFor="jobs-search"
              className="xl:col-span-2"
            >
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                  aria-hidden="true"
                />
                <Input
                  id="jobs-search"
                  name="search"
                  type="search"
                  placeholder="Search by job title..."
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  className="pl-9"
                />
              </div>
            </FormField>

            <FormField label="Department" htmlFor="jobs-department">
              <Input
                id="jobs-department"
                name="department"
                type="text"
                placeholder="Exact department name"
                value={departmentInput}
                onChange={(event) => setDepartmentInput(event.target.value)}
              />
            </FormField>

            <FormField label="Status" htmlFor="jobs-status">
              <Select
                id="jobs-status"
                name="status"
                value={query.status}
                onChange={(event) =>
                  setQuery((prev) => ({
                    ...prev,
                    status: event.target.value as JobStatus | "",
                    page: 1,
                  }))
                }
              >
                <option value="">All statuses</option>
                {JOB_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="Sort by" htmlFor="jobs-sort-by">
              <Select
                id="jobs-sort-by"
                name="sort_by"
                value={query.sortBy}
                onChange={(event) =>
                  setQuery((prev) => ({
                    ...prev,
                    sortBy: event.target.value as JobSortField,
                    page: 1,
                  }))
                }
              >
                {JOB_SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="Direction" htmlFor="jobs-sort-order">
              <Select
                id="jobs-sort-order"
                name="sort_order"
                value={query.sortOrder}
                onChange={(event) =>
                  setQuery((prev) => ({
                    ...prev,
                    sortOrder: event.target.value as SortOrder,
                    page: 1,
                  }))
                }
              >
                {JOB_SORT_ORDER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-text-secondary">
              {isLoading
                ? "Loading jobs..."
                : error
                  ? "Unable to load jobs"
                  : result
                    ? `${result.total} ${result.total === 1 ? "job" : "jobs"} found`
                    : "No jobs"}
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
            ) : null}
          </div>
        </CardContent>
      </Card>

      {error ? (
        <ErrorState
          title="Failed to load jobs"
          description={error}
          onRetry={triggerRefresh}
        />
      ) : isLoading ? (
        <div
          aria-busy="true"
          className="overflow-hidden rounded-[var(--radius-card)] border border-border-subtle bg-surface shadow-[var(--shadow-card)]"
        >
          <span role="status" className="sr-only">
            Loading jobs...
          </span>
          <div className="border-b border-border-subtle bg-surface-subtle px-6 py-3">
            <Skeleton className="h-4 w-48" />
          </div>
          <div className="divide-y divide-border-subtle/80">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center"
              >
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-56" />
                  <Skeleton className="h-3 w-36" />
                </div>
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-6 w-16 rounded-full" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      ) : !result || result.items.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-5 w-5" aria-hidden="true" />}
          title={
            hasActiveFilters ? "No jobs match your filters" : "No job postings yet"
          }
          description={
            hasActiveFilters
              ? "Try adjusting your search, department, or status filters."
              : "Create your first job posting to start collecting resumes and matching candidates."
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Link
                href="/jobs/new"
                className={buttonVariants({ size: "sm" })}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create job
              </Link>
            )
          }
        />
      ) : (
        <div className="overflow-hidden rounded-[var(--radius-card)] border border-border-subtle bg-surface shadow-[var(--shadow-card)]">
          <div
            className={`hidden gap-4 border-b border-border-subtle bg-surface-subtle px-6 py-3 text-[11px] font-semibold uppercase tracking-[0.04em] text-text-secondary md:grid ${ROW_GRID}`}
          >
            <span>Job</span>
            <span>Work arrangement</span>
            <span>Skills</span>
            <span>Status</span>
            <span>Updated</span>
            <span className="text-right">Actions</span>
          </div>

          <ul className="divide-y divide-border-subtle/80">
            {result.items.map((job) => {
              const statusMeta = getJobStatusMeta(job.status);
              return (
                <li
                  key={job.id}
                  className={`flex flex-col gap-3 px-4 py-4 transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-subtle/80 sm:px-6 md:grid md:items-center md:gap-4 ${ROW_GRID}`}
                >
                  <div className="min-w-0">
                    <Link
                      href={`/jobs/${job.id}`}
                      className="break-words text-sm font-semibold text-text-primary transition-colors hover:text-brand-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
                    >
                      {job.title}
                    </Link>
                    <p className="mt-0.5 truncate text-xs text-text-secondary">
                      {job.department ?? "No department"}
                      {job.location ? ` · ${job.location}` : ""}
                    </p>
                    <p className="mt-1 line-clamp-1 text-xs text-text-muted">
                      {job.description}
                    </p>
                  </div>

                  <div className="text-xs text-text-body">
                    <p className="font-medium text-text-body md:font-normal">
                      {formatEmploymentType(job.employment_type)}
                    </p>
                    <p className="mt-0.5 text-text-secondary">
                      {formatExperienceRange(
                        job.experience_min,
                        job.experience_max
                      )}
                    </p>
                  </div>

                  <div className="text-xs text-text-body">
                    <p>{job.required_skills.length} required</p>
                    <p className="mt-0.5 text-text-secondary">
                      {job.preferred_skills.length} preferred
                    </p>
                  </div>

                  <div>
                    <Badge size="sm" variant={statusMeta.variant} dot>
                      {statusMeta.label}
                    </Badge>
                  </div>

                  <div className="text-xs text-text-secondary tabular-nums">
                    <p>{formatDate(job.updated_at)}</p>
                    <p className="mt-0.5 text-text-muted">
                      Created {formatDate(job.created_at)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
                    <Link
                      href={`/jobs/${job.id}`}
                      aria-label={`View details for ${job.title}`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                      })}
                    >
                      View
                    </Link>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setArchiveTarget(job)}
                      aria-label={`Archive ${job.title}`}
                      leftIcon={
                        <Archive
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      }
                      className="text-danger-600 hover:bg-danger-50 hover:text-danger-700"
                    >
                      Archive
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>

          <Pagination
            page={result.page}
            pageSize={result.page_size}
            total={result.total}
            totalPages={result.total_pages}
            hasNext={result.has_next}
            hasPrevious={result.has_previous}
            itemLabel="jobs"
            isLoading={isLoading}
            onPageChange={(page) =>
              setQuery((prev) => ({ ...prev, page }))
            }
            onPageSizeChange={(pageSize) =>
              setQuery((prev) => ({ ...prev, pageSize, page: 1 }))
            }
          />
        </div>
      )}

      {archiveTarget ? (
        <ArchiveJobDialog
          job={archiveTarget}
          onClose={() => setArchiveTarget(null)}
          onArchived={() => {
            setArchiveTarget(null);
            triggerRefresh();
          }}
        />
      ) : null}
    </div>
  );
}

export default function JobsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-64 w-full" />
        </div>
      }
    >
      <JobsPageContent />
    </React.Suspense>
  );
}
