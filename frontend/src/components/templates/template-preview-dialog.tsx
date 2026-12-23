"use client";

import * as React from "react";
import Link from "next/link";
import { Briefcase, Copy, Eye, Pencil, Sparkles } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  FormField,
  Input,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { templatesApi } from "@/lib/api/services";
import { INTERVIEW_ROUND_LABELS } from "@/lib/interviews/labels";
import {
  ALLOWED_EMAIL_PLACEHOLDERS,
  getInterviewTemplateMetadata,
  getJobTemplateMetadata,
  TEMPLATE_CATEGORY_BADGE_VARIANT,
  TEMPLATE_CATEGORY_LABELS,
} from "@/lib/templates/labels";
import type { TemplateRead, TemplateRenderResponse } from "@/lib/types/api";
import { formatDateTime } from "@/lib/utils";

export interface TemplatePreviewDialogProps {
  open: boolean;
  template: TemplateRead | null;
  onClose: () => void;
  onEdit: (template: TemplateRead) => void;
  onDuplicate: (template: TemplateRead) => void;
  isDuplicating?: boolean;
}

export function TemplatePreviewDialog({
  open,
  template,
  onClose,
  onEdit,
  onDuplicate,
  isDuplicating = false,
}: TemplatePreviewDialogProps) {
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [rendered, setRendered] = React.useState<TemplateRenderResponse | null>(
    null
  );
  const [renderError, setRenderError] = React.useState<string | null>(null);
  const [isRendering, setIsRendering] = React.useState(false);

  React.useEffect(() => {
    if (!open || !template) return;
    const initial: Record<string, string> = {};
    for (const key of template.placeholders) {
      initial[key] = "";
    }
    setValues(initial);
    setRendered(null);
    setRenderError(null);
  }, [open, template]);

  if (!template) return null;

  const jobMeta =
    template.category === "job_description"
      ? getJobTemplateMetadata(template.metadata)
      : null;
  const interviewMeta =
    template.category === "interview"
      ? getInterviewTemplateMetadata(template.metadata)
      : null;

  function fillSampleValues() {
    if (!template) return;
    const next: Record<string, string> = {};
    for (const key of template.placeholders) {
      const def = ALLOWED_EMAIL_PLACEHOLDERS.find((item) => item.key === key);
      next[key] = def ? def.example : "";
    }
    setValues(next);
  }

  async function handleRender() {
    if (!template || isRendering) return;
    setRenderError(null);
    setIsRendering(true);
    try {
      const result = await templatesApi.render(template.id, { values });
      setRendered(result);
    } catch (err) {
      setRenderError(
        getReadableErrorMessage(err, "Unable to render template preview.")
      );
    } finally {
      setIsRendering(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={template.name}
      description={
        template.description ??
        `Preview ${TEMPLATE_CATEGORY_LABELS[template.category].toLowerCase()} template`
      }
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => onDuplicate(template)}
            isLoading={isDuplicating}
            leftIcon={<Copy className="h-4 w-4" aria-hidden="true" />}
          >
            Duplicate
          </Button>
          {template.category === "job_description" ? (
            <Link
              href={`/jobs/new?template=${template.id}`}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-border-subtle bg-surface px-3.5 text-sm font-medium text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <Briefcase className="h-4 w-4" aria-hidden="true" />
              Use in New Job
            </Link>
          ) : null}
          <Button
            type="button"
            onClick={() => {
              onClose();
              onEdit(template);
            }}
            leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}
          >
            Edit template
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
          <Badge variant={TEMPLATE_CATEGORY_BADGE_VARIANT[template.category]}>
            {TEMPLATE_CATEGORY_LABELS[template.category]}
          </Badge>
          <span>Updated {formatDateTime(template.updated_at)}</span>
          {template.created_by_email ? (
            <span>by {template.created_by_email}</span>
          ) : null}
        </div>

        {jobMeta && (jobMeta.department || jobMeta.requiredSkills.length > 0) ? (
          <div className="space-y-2 rounded-[var(--radius-control)] border border-border-subtle bg-canvas p-3">
            <p className="text-xs font-medium text-text-secondary">
              Job form defaults
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {jobMeta.department ? (
                <Badge variant="neutral">Department: {jobMeta.department}</Badge>
              ) : null}
              {jobMeta.requiredSkills.map((skill) => (
                <Badge key={skill} variant="brand">
                  {skill}
                </Badge>
              ))}
            </div>
          </div>
        ) : null}

        {interviewMeta &&
        (interviewMeta.interviewRound ||
          interviewMeta.durationMinutes !== null) ? (
          <div className="space-y-2 rounded-[var(--radius-control)] border border-border-subtle bg-canvas p-3">
            <p className="text-xs font-medium text-text-secondary">
              Interview defaults
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {interviewMeta.interviewRound ? (
                <Badge variant="success">
                  Round: {INTERVIEW_ROUND_LABELS[interviewMeta.interviewRound]}
                </Badge>
              ) : null}
              {interviewMeta.durationMinutes !== null ? (
                <Badge variant="neutral">
                  Duration: {interviewMeta.durationMinutes} min
                </Badge>
              ) : null}
            </div>
          </div>
        ) : null}

        {template.category === "email" && template.subject ? (
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
              Subject
            </p>
            <p className="rounded-[var(--radius-control)] border border-border-subtle bg-canvas px-3 py-2 text-sm font-medium text-text-primary">
              {template.subject}
            </p>
          </div>
        ) : null}

        <div className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
            Content
          </p>
          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius-control)] border border-border-subtle bg-canvas p-3 font-sans text-sm leading-relaxed text-text-primary">
            {template.content}
          </pre>
        </div>

        {template.category === "email" ? (
          <div className="space-y-4 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-text-primary">
                  Safe placeholder preview
                </h3>
                <p className="text-xs text-text-secondary">
                  Preview only — HireLens does not send emails automatically.
                </p>
              </div>
              {template.placeholders.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={fillSampleValues}
                  leftIcon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Fill sample values
                </Button>
              ) : null}
            </div>

            {template.placeholders.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {template.placeholders.map((key) => {
                  const def = ALLOWED_EMAIL_PLACEHOLDERS.find(
                    (item) => item.key === key
                  );
                  return (
                    <FormField
                      key={key}
                      label={def ? def.label : key}
                      htmlFor={`preview-var-${key}`}
                    >
                      <Input
                        id={`preview-var-${key}`}
                        value={values[key] ?? ""}
                        placeholder={def ? def.example : `Value for ${key}`}
                        onChange={(event) =>
                          setValues((prev) => ({
                            ...prev,
                            [key]: event.target.value,
                          }))
                        }
                      />
                    </FormField>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-text-secondary">
                No placeholders detected in this email template.
              </p>
            )}

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => void handleRender()}
                isLoading={isRendering}
                leftIcon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Render preview
              </Button>
            </div>

            {renderError ? (
              <Alert variant="danger" title="Preview failed">
                {renderError}
              </Alert>
            ) : null}

            {rendered ? (
              <div className="space-y-3 rounded-[var(--radius-control)] border border-brand-200 bg-brand-50/40 p-3">
                <p className="text-xs font-semibold text-brand-700">
                  Rendered draft preview
                </p>
                {rendered.rendered_subject !== null ? (
                  <p className="text-sm font-medium text-text-primary">
                    <span className="text-text-secondary">Subject: </span>
                    {rendered.rendered_subject}
                  </p>
                ) : null}
                <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-[var(--radius-control)] border border-border-subtle bg-surface p-3 font-sans text-sm leading-relaxed text-text-primary">
                  {rendered.rendered_content}
                </pre>
                {rendered.unknown_placeholders.length > 0 ? (
                  <p className="text-xs text-warning-700">
                    Unrecognized placeholders left unchanged:{" "}
                    {rendered.unknown_placeholders.join(", ")}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
