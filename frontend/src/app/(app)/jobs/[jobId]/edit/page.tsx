"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Briefcase } from "lucide-react";
import {
  Breadcrumbs,
  buttonVariants,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
} from "@/components/ui";
import { JobForm } from "@/components/jobs/job-form";
import { useToast } from "@/components/ui/toast";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { jobsApi } from "@/lib/api/services";
import { jobToFormValues, type JobFormValues } from "@/lib/jobs/form";
import type { JobCreate, JobRead } from "@/lib/types/api";

export default function EditJobPage() {
  const params = useParams<{ jobId: string }>();
  const router = useRouter();
  const { toast } = useToast();
  const jobId = typeof params.jobId === "string" ? params.jobId : "";

  const [job, setJob] = React.useState<JobRead | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [notFound, setNotFound] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const submittingRef = React.useRef(false);

  const loadJob = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!jobId) {
        setNotFound(true);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setLoadError(null);
      setNotFound(false);
      try {
        const loaded = await jobsApi.get(jobId, signal);
        if (signal?.aborted) return;
        setJob(loaded);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        if (signal?.aborted) return;
        if (error instanceof ApiError && error.isNotFound) {
          setNotFound(true);
          setJob(null);
        } else {
          setLoadError(
            getReadableErrorMessage(error, "Unable to load this job.")
          );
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

  const initialValues = React.useMemo<JobFormValues | null>(
    () => (job ? jobToFormValues(job) : null),
    [job]
  );

  async function handleUpdate(payload: JobCreate) {
    if (isSubmitting || submittingRef.current || !job) return;
    submittingRef.current = true;
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const updated = await jobsApi.update(job.id, payload);
      toast({
        variant: "success",
        title: "Job updated",
        description: `${updated.title} has been saved.`,
      });
      router.push(`/jobs/${updated.id}`);
      router.refresh();
    } catch (error) {
      setSubmitError(
        getReadableErrorMessage(
          error,
          "Unable to update the job. Please try again."
        )
      );
      toast({
        variant: "danger",
        title: "Changes could not be saved",
        description: "Review the error details and try again.",
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Breadcrumbs
          items={[
            { label: "Jobs", href: "/jobs" },
            { label: "Edit job" },
          ]}
        />
        <div className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-64" />
        </div>
        <span role="status" className="sr-only">
          Loading job...
        </span>
        <Card>
          <CardContent className="space-y-4 py-6">
            <Skeleton className="h-10 w-full" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
            <Skeleton className="h-28 w-full" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-4 py-6">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-6">
        <Breadcrumbs
          items={[
            { label: "Jobs", href: "/jobs" },
            { label: "Edit job" },
          ]}
        />
        <PageHeader
          eyebrow="Requisitions"
          title="Edit job"
          description="Update job requirements and hiring status."
        />
        <ErrorState
          title="Could not load job"
          description={loadError}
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

  if (notFound || !job || !initialValues) {
    return (
      <div className="space-y-6">
        <Breadcrumbs
          items={[
            { label: "Jobs", href: "/jobs" },
            { label: "Edit job" },
          ]}
        />
        <PageHeader
          eyebrow="Requisitions"
          title="Edit job"
          description="Update job requirements and hiring status."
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

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Jobs", href: "/jobs" },
          { label: job.title, href: `/jobs/${job.id}` },
          { label: "Edit job" },
        ]}
      />
      <PageHeader
        eyebrow="Requisitions"
        title="Edit job"
        description={`Update requirements, skills, or status for ${job.title}.`}
      />
      <JobForm
        key={job.id}
        mode="edit"
        initialValues={initialValues}
        isSubmitting={isSubmitting}
        submitError={submitError}
        onSubmit={handleUpdate}
        onCancel={() => router.push(`/jobs/${job.id}`)}
        onDismissSubmitError={() => setSubmitError(null)}
      />
    </div>
  );
}
