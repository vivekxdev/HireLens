"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, BookmarkCheck, Briefcase, RefreshCw } from "lucide-react";
import {
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  PageHeader,
  Pagination,
  Skeleton,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { jobsApi } from "@/lib/api/services";
import { getJobStatusMeta } from "@/lib/jobs/labels";
import type { JobListResponse } from "@/lib/types/api";
import { formatDate } from "@/lib/utils";

const PAGE_SIZE = 20;

export default function ShortlistsPage() {
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<JobListResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);

  const loadJobs = React.useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await jobsApi.list(
          { page, page_size: PAGE_SIZE, sort_by: "updated_at", sort_order: "desc" },
          signal
        );
        if (signal?.aborted) return;
        setData(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        setError(getReadableErrorMessage(err, "Unable to load jobs for shortlists."));
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [page]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadJobs(controller.signal);
    return () => controller.abort();
  }, [loadJobs, refreshKey]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Shortlists"
        description="Shortlists are managed per active job in the backend API. Choose a job below to view its shortlisted candidates."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => setRefreshKey((k) => k + 1)}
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
        }
      />

      {error ? (
        <ErrorState
          title="Could not load jobs"
          description={error}
          onRetry={() => setRefreshKey((k) => k + 1)}
        />
      ) : isLoading ? (
        <div className="space-y-3" aria-busy="true">
          <span role="status" className="sr-only">
            Loading jobs...
          </span>
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={<BookmarkCheck className="h-5 w-5" aria-hidden="true" />}
          title="No active jobs yet"
          description="Create a job requisition and upload resumes before shortlisting candidates."
          action={
            <Link href="/jobs/new" className={buttonVariants({ size: "sm" })}>
              Create Job
            </Link>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <ul className="divide-y divide-border-subtle/80">
              {data.items.map((job) => {
                const statusMeta = getJobStatusMeta(job.status);
                return (
                  <li
                    key={job.id}
                    className="flex flex-col gap-3 px-4 py-4 transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-subtle/70 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
                        <Briefcase className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold text-text-primary">
                            {job.title}
                          </p>
                          <Badge size="sm" variant={statusMeta.variant} dot>
                            {statusMeta.label}
                          </Badge>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-text-secondary">
                          {[job.department, job.location].filter(Boolean).join(" · ") ||
                            "No department or location"}{" "}
                          · Updated {formatDate(job.updated_at)}
                        </p>
                      </div>
                    </div>
                    <Link
                      href={`/jobs/${job.id}/matches?tab=shortlist`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                      })}
                    >
                      Open shortlist
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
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
              itemLabel="jobs"
              isLoading={isLoading}
              onPageChange={setPage}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
