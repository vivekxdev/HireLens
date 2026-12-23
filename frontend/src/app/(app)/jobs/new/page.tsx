"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Breadcrumbs, Button, PageHeader, Skeleton } from "@/components/ui";
import { JobForm } from "@/components/jobs/job-form";
import { useToast } from "@/components/ui/toast";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { jobsApi, templatesApi } from "@/lib/api/services";
import {
  createEmptyJobFormValues,
  type JobFormValues,
} from "@/lib/jobs/form";
import { getJobTemplateMetadata } from "@/lib/templates/labels";
import type { JobCreate, TemplateRead } from "@/lib/types/api";

function templateToJobFormValues(template: TemplateRead): JobFormValues {
  const base = createEmptyJobFormValues();
  const meta = getJobTemplateMetadata(template.metadata);
  return {
    ...base,
    title: template.name,
    description: template.content,
    department: meta.department,
    required_skills: meta.requiredSkills.map((name) => ({
      name,
      category: "",
      weight: "1",
    })),
  };
}

function NewJobContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const templateId = searchParams.get("template");
  const { toast } = useToast();

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const submittingRef = React.useRef(false);

  const [loadedTemplate, setLoadedTemplate] =
    React.useState<TemplateRead | null>(null);
  const [templateLoading, setTemplateLoading] = React.useState(
    Boolean(templateId)
  );
  const [templateError, setTemplateError] = React.useState<string | null>(null);
  const [formKey, setFormKey] = React.useState("blank");
  const [initialValues, setInitialValues] = React.useState<JobFormValues>(() =>
    createEmptyJobFormValues()
  );

  React.useEffect(() => {
    if (!templateId) {
      setLoadedTemplate(null);
      setTemplateError(null);
      setTemplateLoading(false);
      return;
    }

    const controller = new AbortController();
    setTemplateLoading(true);
    setTemplateError(null);

    templatesApi
      .get(templateId, controller.signal)
      .then((template) => {
        if (controller.signal.aborted) return;
        if (template.category !== "job_description") {
          setLoadedTemplate(null);
          setTemplateError(
            "Selected template is not a Job Description template. Starting with a blank form."
          );
          setInitialValues(createEmptyJobFormValues());
          setFormKey("blank-invalid");
        } else {
          setLoadedTemplate(template);
          setInitialValues(templateToJobFormValues(template));
          setFormKey(`tpl-${template.id}`);
        }
        setTemplateLoading(false);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLoadedTemplate(null);
        setTemplateError(
          getReadableErrorMessage(
            error,
            "Unable to load the selected template. You can continue with a blank form."
          )
        );
        setInitialValues(createEmptyJobFormValues());
        setFormKey("blank-error");
        setTemplateLoading(false);
      });

    return () => controller.abort();
  }, [templateId]);

  function handleClearTemplate() {
    setLoadedTemplate(null);
    setTemplateError(null);
    setInitialValues(createEmptyJobFormValues());
    setFormKey(`blank-${Date.now()}`);
    router.replace("/jobs/new");
  }

  async function handleCreate(payload: JobCreate) {
    if (isSubmitting || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const created = await jobsApi.create(payload);
      toast({
        variant: "success",
        title: "Job created",
        description: `${created.title} is ready for resumes and matching.`,
      });
      router.push(`/jobs/${created.id}`);
    } catch (error) {
      setSubmitError(
        getReadableErrorMessage(
          error,
          "Unable to create the job. Please try again."
        )
      );
      toast({
        variant: "danger",
        title: "Job could not be created",
        description: "Review the error details and try again.",
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[{ label: "Jobs", href: "/jobs" }, { label: "New job" }]}
      />
      <PageHeader
        eyebrow="Requisitions"
        title="Create job"
        description="Define the role, requirements, and skills used to match candidates."
      />

      {templateError ? (
        <Alert variant="warning" title="Template not applied">
          {templateError}
        </Alert>
      ) : null}

      {loadedTemplate ? (
        <Alert variant="info" title={`Prefilled from template: ${loadedTemplate.name}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Review and adjust the prefilled fields before creating the job.
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleClearTemplate}
            >
              Start blank
            </Button>
          </div>
        </Alert>
      ) : null}

      {templateLoading ? (
        <div className="space-y-4" aria-label="Loading job template">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <JobForm
          key={formKey}
          mode="create"
          initialValues={initialValues}
          isSubmitting={isSubmitting}
          submitError={submitError}
          onSubmit={handleCreate}
          onCancel={() => router.push("/jobs")}
          onDismissSubmitError={() => setSubmitError(null)}
        />
      )}
    </div>
  );
}

export default function NewJobPage() {
  return (
    <React.Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-64 w-full" />
        </div>
      }
    >
      <NewJobContent />
    </React.Suspense>
  );
}
