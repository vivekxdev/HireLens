import Link from "next/link";
import { ArrowRight, Briefcase, Plus } from "lucide-react";
import {
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Skeleton,
} from "@/components/ui";
import { getJobStatusMeta } from "@/lib/jobs/labels";
import type { JobRead } from "@/lib/types/api";
import { formatDate } from "@/lib/utils";

export function RecentJobsCard({
  jobs,
  isLoading,
  error,
  onRetry,
}: {
  jobs: JobRead[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <div className="min-w-0">
          <CardTitle>Recent Jobs</CardTitle>
          <CardDescription>
            Most recently updated non-archived requisitions.
          </CardDescription>
        </div>
        <Link
          href="/jobs?status=open"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-600 transition-colors hover:text-brand-700"
        >
          View all jobs
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </CardHeader>

      <CardContent className="p-0">
        {isLoading ? (
          <div className="space-y-3 p-6" aria-busy="true">
            <span role="status" className="sr-only">
              Loading recent jobs...
            </span>
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : error ? (
          <div className="p-5">
            <ErrorState
              title="Could not load recent jobs"
              description={error}
              onRetry={onRetry}
              className="py-8"
            />
          </div>
        ) : jobs.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<Briefcase className="h-5 w-5" aria-hidden="true" />}
              title="No jobs created yet"
              description="Create your first job requisition to start uploading resumes and matching candidates."
              action={
                <Link
                  href="/jobs/new"
                  className={buttonVariants({ size: "sm" })}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Create Job
                </Link>
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-border-subtle/80">
            {jobs.map((job) => {
              const statusMeta = getJobStatusMeta(job.status);
              const metaParts = [job.department, job.location].filter(Boolean);
              return (
                <li key={job.id}>
                  <Link
                    href={`/jobs/${job.id}`}
                    className="group flex flex-col gap-2 px-5 py-3.5 transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[var(--hl-ring-brand)] sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-text-primary transition-colors group-hover:text-brand-700">
                        {job.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-text-secondary">
                        {metaParts.length > 0
                          ? metaParts.join(" · ")
                          : "No department or location"}
                        {" · "}
                        {job.required_skills.length} required{" "}
                        {job.required_skills.length === 1 ? "skill" : "skills"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <Badge size="sm" variant={statusMeta.variant} dot>
                        {statusMeta.label}
                      </Badge>
                      <span className="text-xs text-text-muted tabular-nums">
                        {formatDate(job.updated_at)}
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
