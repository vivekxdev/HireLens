"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  Archive,
  BookmarkCheck,
  Briefcase,
  FileUp,
  Pencil,
  Users,
} from "lucide-react";
import {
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
  PageHeader,
  Skeleton,
} from "@/components/ui";
import { ArchiveJobDialog } from "@/components/jobs/archive-job-dialog";
import { UploadResumesDialog } from "@/components/jobs/upload-resumes-dialog";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { jobsApi } from "@/lib/api/services";
import {
  formatEducationLevel,
  formatEmploymentType,
  formatExperienceRange,
  getJobStatusMeta,
} from "@/lib/jobs/labels";
import type { JobRead, JobSkillRead } from "@/lib/types/api";
import { formatDateTime } from "@/lib/utils";

function SkillList({
  skills,
  emptyLabel,
}: {
  skills: JobSkillRead[];
  emptyLabel: string;
}) {
  if (skills.length === 0) {
    return <p className="text-sm text-text-secondary">{emptyLabel}</p>;
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {skills.map((skill) => (
        <li
          key={skill.name}
          className="inline-flex items-center gap-2 rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle px-2.5 py-1.5 text-xs text-text-body"
        >
          <span className="font-medium text-text-primary">{skill.name}</span>
          {skill.category ? (
            <span className="text-text-muted">· {skill.category}</span>
          ) : null}
          <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-text-secondary ring-1 ring-border-subtle">
            Weight {skill.weight}
          </span>
        </li>
      ))}
    </ul>
  );
}

function OverviewRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-xs font-medium text-text-secondary">{label}</dt>
      <dd className="min-w-0 break-words text-right text-sm font-medium text-text-primary">
        {children}
      </dd>
    </div>
  );
}

export default function JobDetailsPage() {
  const params = useParams<{ jobId: string }>();
  const router = useRouter();
  const jobId = typeof params.jobId === "string" ? params.jobId : "";

  const [job, setJob] = React.useState<JobRead | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notFound, setNotFound] = React.useState(false);
  const [archiveOpen, setArchiveOpen] = React.useState(false);
  const [uploadOpen, setUploadOpen] = React.useState(false);

  const loadJob = React.useCallback(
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
        const loaded = await jobsApi.get(jobId, signal);
        if (signal?.aborted) return;
        setJob(loaded);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        if (err instanceof ApiError && err.isNotFound) {
          setNotFound(true);
          setJob(null);
        } else {
          setError(getReadableErrorMessage(err, "Unable to load this job."));
        }
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [jobId]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadJob(controller.signal);
    return () => controller.abort();
  }, [loadJob]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Breadcrumbs
          items={[{ label: "Jobs", href: "/jobs" }, { label: "Job details" }]}
        />
        <div className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-4 w-48" />
        </div>
        <span role="status" className="sr-only">
          Loading job...
        </span>
        <Skeleton className="h-20 w-full rounded-xl" />
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardContent className="space-y-3 py-6">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-4 w-2/3" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-3 py-6">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-8 w-full" />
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
        <Breadcrumbs
          items={[{ label: "Jobs", href: "/jobs" }, { label: "Job details" }]}
        />
        <PageHeader
          eyebrow="Job details"
          title="Job details"
          description="Review job requirements, skills, and candidate workflow actions."
        />
        <ErrorState
          title="Could not load job"
          description={error}
          onRetry={() => void loadJob()}
          action={
            <Link
              href="/jobs"
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              Back to jobs
            </Link>
          }
        />
      </div>
    );
  }

  if (notFound || !job) {
    return (
      <div className="space-y-6">
        <Breadcrumbs
          items={[{ label: "Jobs", href: "/jobs" }, { label: "Job details" }]}
        />
        <PageHeader
          eyebrow="Job details"
          title="Job details"
          description="Review job requirements, skills, and candidate workflow actions."
        />
        <EmptyState
          icon={<Briefcase className="h-5 w-5" aria-hidden="true" />}
          title="Job not found"
          description="This job may have been archived or does not exist in your organization."
          action={
            <Link
              href="/jobs"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Back to jobs
            </Link>
          }
        />
      </div>
    );
  }

  const statusMeta = getJobStatusMeta(job.status);
  const locationSummary =
    [job.department, job.location].filter(Boolean).join(" · ") ||
    "No department or location specified.";

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Jobs", href: "/jobs" },
          { label: job.title },
        ]}
      />

      <PageHeader
        eyebrow="Job details"
        title={job.title}
        description={locationSummary}
        actions={
          <>
            <Link
              href={`/jobs/${job.id}/edit`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit job
            </Link>
            <Button
              variant="danger"
              size="sm"
              onClick={() => setArchiveOpen(true)}
              leftIcon={<Archive className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Archive job
            </Button>
          </>
        }
      />

      <Card>
        <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-text-primary">
              Candidate pipeline
            </p>
            <p className="mt-0.5 text-xs text-text-secondary">
              Upload PDF resumes to this job or review ranked candidate matches.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => setUploadOpen(true)}
              leftIcon={<FileUp className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Upload resumes
            </Button>
            <Link
              href={`/jobs/${job.id}/matches`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              View matched candidates
            </Link>
            <Link
              href={`/jobs/${job.id}/matches?tab=shortlist`}
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Shortlisted
            </Link>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Job description</CardTitle>
              <CardDescription>
                Role overview and responsibilities shared with candidates.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-line text-sm leading-relaxed text-text-body">
                {job.description}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Skills</CardTitle>
              <CardDescription>
                Skills used by HireLens to evaluate candidate fit.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-text-primary">
                    Required skills
                  </h3>
                  <Badge variant="brand">{job.required_skills.length}</Badge>
                </div>
                <SkillList
                  skills={job.required_skills}
                  emptyLabel="No required skills specified."
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-text-primary">
                    Preferred skills
                  </h3>
                  <Badge variant="neutral">
                    {job.preferred_skills.length}
                  </Badge>
                </div>
                <SkillList
                  skills={job.preferred_skills}
                  emptyLabel="No preferred skills specified."
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Certifications & credentials</CardTitle>
              <CardDescription>
                Required certifications evaluated during candidate matching.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {job.required_certifications.length === 0 ? (
                <p className="text-sm text-text-secondary">
                  No required certifications specified.
                </p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {job.required_certifications.map((certification) => (
                    <li key={certification}>
                      <Badge variant="neutral">{certification}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Job overview</CardTitle>
              <CardDescription>
                Core metadata and hiring requirements.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3.5">
                <OverviewRow label="Status">
                  <Badge variant={statusMeta.variant} dot>
                    {statusMeta.label}
                  </Badge>
                </OverviewRow>
                <OverviewRow label="Department">
                  {job.department ?? "Not specified"}
                </OverviewRow>
                <OverviewRow label="Location">
                  {job.location ?? "Not specified"}
                </OverviewRow>
                <OverviewRow label="Employment type">
                  {formatEmploymentType(job.employment_type)}
                </OverviewRow>
                <OverviewRow label="Experience">
                  {formatExperienceRange(
                    job.experience_min,
                    job.experience_max
                  )}
                </OverviewRow>
                <OverviewRow label="Education">
                  {formatEducationLevel(job.education_min_level)}
                </OverviewRow>
                <OverviewRow label="Created">
                  {formatDateTime(job.created_at)}
                </OverviewRow>
                <OverviewRow label="Last updated">
                  {formatDateTime(job.updated_at)}
                </OverviewRow>
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>

      {archiveOpen ? (
        <ArchiveJobDialog
          job={job}
          onClose={() => setArchiveOpen(false)}
          onArchived={() => {
            setArchiveOpen(false);
            router.push("/jobs");
            router.refresh();
          }}
        />
      ) : null}

      {uploadOpen ? (
        <UploadResumesDialog
          job={job}
          onClose={() => setUploadOpen(false)}
        />
      ) : null}
    </div>
  );
}
