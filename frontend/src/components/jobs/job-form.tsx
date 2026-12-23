"use client";

import * as React from "react";
import { Save } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  FormField,
  Input,
  Select,
  Textarea,
} from "@/components/ui";
import { SkillsEditor } from "@/components/jobs/skills-editor";
import {
  buildJobPayload,
  createEmptySkill,
  hasJobFormErrors,
  isJobFormDirty,
  validateJobForm,
  type JobFormErrors,
  type JobFormValues,
  type JobSkillFormValue,
} from "@/lib/jobs/form";
import {
  EDUCATION_LEVEL_OPTIONS,
  EMPLOYMENT_TYPE_OPTIONS,
  JOB_STATUS_OPTIONS,
} from "@/lib/jobs/labels";
import type {
  EducationLevel,
  EmploymentType,
  JobCreate,
  JobStatus,
} from "@/lib/types/api";

type ScalarFormField =
  | "title"
  | "description"
  | "department"
  | "location"
  | "employment_type"
  | "status"
  | "experience_min"
  | "experience_max"
  | "education_min_level"
  | "required_certifications";

export interface JobFormProps {
  mode: "create" | "edit";
  initialValues: JobFormValues;
  isSubmitting: boolean;
  submitError: string | null;
  onSubmit: (payload: JobCreate) => Promise<void>;
  onCancel: () => void;
  onDismissSubmitError?: () => void;
}

function getFirstErrorElementId(errors: JobFormErrors): string | null {
  if (errors.title) return "job-title";
  if (errors.description) return "job-description";
  if (errors.department) return "job-department";
  if (errors.location) return "job-location";
  if (errors.employment_type) return "job-employment-type";
  if (errors.status) return "job-status";
  if (errors.experience_min) return "job-experience-min";
  if (errors.experience_max) return "job-experience-max";
  if (errors.education_min_level) return "job-education-level";
  if (errors.required_certifications) return "job-certifications";

  if (errors.required_skill_rows) {
    const index = Object.keys(errors.required_skill_rows)
      .map(Number)
      .sort((a, b) => a - b)[0];
    if (index !== undefined) {
      const row = errors.required_skill_rows[index];
      if (row.name) return `required-skill-${index}-name`;
      if (row.category) return `required-skill-${index}-category`;
      if (row.weight) return `required-skill-${index}-weight`;
    }
  }

  if (errors.preferred_skill_rows) {
    const index = Object.keys(errors.preferred_skill_rows)
      .map(Number)
      .sort((a, b) => a - b)[0];
    if (index !== undefined) {
      const row = errors.preferred_skill_rows[index];
      if (row.name) return `preferred-skill-${index}-name`;
      if (row.category) return `preferred-skill-${index}-category`;
      if (row.weight) return `preferred-skill-${index}-weight`;
    }
  }

  return null;
}

export function JobForm({
  mode,
  initialValues,
  isSubmitting,
  submitError,
  onSubmit,
  onCancel,
  onDismissSubmitError,
}: JobFormProps) {
  const baselineRef = React.useRef<JobFormValues>(initialValues);
  const submittingRef = React.useRef(false);
  const [values, setValues] = React.useState<JobFormValues>(initialValues);
  const [errors, setErrors] = React.useState<JobFormErrors>({});
  const [showDiscardConfirm, setShowDiscardConfirm] = React.useState(false);

  React.useEffect(() => {
    submittingRef.current = isSubmitting;
  }, [isSubmitting]);

  const isDirty = isJobFormDirty(values, baselineRef.current);

  React.useEffect(() => {
    if (!isDirty || isSubmitting) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty, isSubmitting]);

  function clearDismissibleError() {
    onDismissSubmitError?.();
  }

  function updateScalar<K extends ScalarFormField>(
    field: K,
    value: JobFormValues[K]
  ) {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    clearDismissibleError();
  }

  function clearSkillRowError(
    kind: "required" | "preferred",
    index: number
  ) {
    const rowsKey =
      kind === "required" ? "required_skill_rows" : "preferred_skill_rows";
    setErrors((prev) => {
      const rows = prev[rowsKey];
      if (!rows || !rows[index]) return prev;
      const nextRows = { ...rows };
      delete nextRows[index];
      const next = { ...prev };
      if (Object.keys(nextRows).length === 0) {
        delete next[rowsKey];
      } else {
        next[rowsKey] = nextRows;
      }
      return next;
    });
  }

  function updateSkill(
    kind: "required" | "preferred",
    index: number,
    patch: Partial<JobSkillFormValue>
  ) {
    const field = kind === "required" ? "required_skills" : "preferred_skills";
    setValues((prev) => ({
      ...prev,
      [field]: prev[field].map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row
      ),
    }));
    clearSkillRowError(kind, index);
    clearDismissibleError();
  }

  function addSkill(kind: "required" | "preferred") {
    const field = kind === "required" ? "required_skills" : "preferred_skills";
    setValues((prev) => ({
      ...prev,
      [field]: [...prev[field], createEmptySkill()],
    }));
  }

  function removeSkill(kind: "required" | "preferred", index: number) {
    const field = kind === "required" ? "required_skills" : "preferred_skills";
    const rowsKey =
      kind === "required" ? "required_skill_rows" : "preferred_skill_rows";
    setValues((prev) => ({
      ...prev,
      [field]: prev[field].filter((_, rowIndex) => rowIndex !== index),
    }));
    setErrors((prev) => {
      if (!(rowsKey in prev)) return prev;
      const next = { ...prev };
      delete next[rowsKey];
      return next;
    });
    clearDismissibleError();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || submittingRef.current) return;

    const nextErrors = validateJobForm(values);
    setErrors(nextErrors);
    if (hasJobFormErrors(nextErrors)) {
      const elementId = getFirstErrorElementId(nextErrors);
      if (elementId) {
        document.getElementById(elementId)?.focus();
      }
      return;
    }

    submittingRef.current = true;
    try {
      await onSubmit(buildJobPayload(values));
    } finally {
      submittingRef.current = false;
    }
  }

  function handleCancel() {
    if (isSubmitting) return;
    if (isDirty) {
      setShowDiscardConfirm(true);
      return;
    }
    onCancel();
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-6"
      aria-label={mode === "create" ? "Create job form" : "Edit job form"}
    >
      {submitError ? (
        <Alert
          variant="danger"
          title="Unable to save job"
          onDismiss={() => onDismissSubmitError?.()}
        >
          {submitError}
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Role overview</CardTitle>
          <CardDescription>
            Core details candidates and recruiters will see for this job.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <FormField
            label="Job title"
            htmlFor="job-title"
            required
            error={errors.title}
          >
            <Input
              id="job-title"
              name="title"
              type="text"
              placeholder="e.g. Senior Backend Engineer"
              value={values.title}
              onChange={(event) => updateScalar("title", event.target.value)}
              hasError={Boolean(errors.title)}
              aria-describedby={errors.title ? "job-title-error" : undefined}
              disabled={isSubmitting}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Department"
              htmlFor="job-department"
              error={errors.department}
            >
              <Input
                id="job-department"
                name="department"
                type="text"
                placeholder="e.g. Engineering"
                value={values.department}
                onChange={(event) =>
                  updateScalar("department", event.target.value)
                }
                hasError={Boolean(errors.department)}
                aria-describedby={
                  errors.department ? "job-department-error" : undefined
                }
                disabled={isSubmitting}
              />
            </FormField>

            <FormField
              label="Location"
              htmlFor="job-location"
              error={errors.location}
            >
              <Input
                id="job-location"
                name="location"
                type="text"
                placeholder="e.g. Remote or Bengaluru"
                value={values.location}
                onChange={(event) =>
                  updateScalar("location", event.target.value)
                }
                hasError={Boolean(errors.location)}
                aria-describedby={
                  errors.location ? "job-location-error" : undefined
                }
                disabled={isSubmitting}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Employment type"
              htmlFor="job-employment-type"
              error={errors.employment_type}
            >
              <Select
                id="job-employment-type"
                name="employment_type"
                value={values.employment_type}
                onChange={(event) =>
                  updateScalar(
                    "employment_type",
                    event.target.value as EmploymentType | ""
                  )
                }
                hasError={Boolean(errors.employment_type)}
                aria-describedby={
                  errors.employment_type
                    ? "job-employment-type-error"
                    : undefined
                }
                disabled={isSubmitting}
              >
                <option value="">Not specified</option>
                {EMPLOYMENT_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              label="Status"
              htmlFor="job-status"
              error={errors.status}
            >
              <Select
                id="job-status"
                name="status"
                value={values.status}
                onChange={(event) =>
                  updateScalar("status", event.target.value as JobStatus)
                }
                hasError={Boolean(errors.status)}
                aria-describedby={errors.status ? "job-status-error" : undefined}
                disabled={isSubmitting}
              >
                {JOB_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField
            label="Description"
            htmlFor="job-description"
            required
            error={errors.description}
          >
            <Textarea
              id="job-description"
              name="description"
              rows={6}
              placeholder="Describe the role, responsibilities, and what success looks like."
              value={values.description}
              onChange={(event) =>
                updateScalar("description", event.target.value)
              }
              hasError={Boolean(errors.description)}
              aria-describedby={
                errors.description ? "job-description-error" : undefined
              }
              disabled={isSubmitting}
            />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Experience & credentials</CardTitle>
          <CardDescription>
            Set experience expectations, minimum education, and required
            certifications.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Minimum experience (years)"
              htmlFor="job-experience-min"
              error={errors.experience_min}
            >
              <Input
                id="job-experience-min"
                name="experience_min"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                placeholder="e.g. 3"
                value={values.experience_min}
                onChange={(event) =>
                  updateScalar("experience_min", event.target.value)
                }
                hasError={Boolean(errors.experience_min)}
                aria-describedby={
                  errors.experience_min ? "job-experience-min-error" : undefined
                }
                disabled={isSubmitting}
              />
            </FormField>

            <FormField
              label="Maximum experience (years)"
              htmlFor="job-experience-max"
              error={errors.experience_max}
            >
              <Input
                id="job-experience-max"
                name="experience_max"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                placeholder="e.g. 6"
                value={values.experience_max}
                onChange={(event) =>
                  updateScalar("experience_max", event.target.value)
                }
                hasError={Boolean(errors.experience_max)}
                aria-describedby={
                  errors.experience_max ? "job-experience-max-error" : undefined
                }
                disabled={isSubmitting}
              />
            </FormField>
          </div>

          <FormField
            label="Minimum education level"
            htmlFor="job-education-level"
            error={errors.education_min_level}
          >
            <Select
              id="job-education-level"
              name="education_min_level"
              value={values.education_min_level}
              onChange={(event) =>
                updateScalar(
                  "education_min_level",
                  event.target.value as EducationLevel | ""
                )
              }
              hasError={Boolean(errors.education_min_level)}
              aria-describedby={
                errors.education_min_level
                  ? "job-education-level-error"
                  : undefined
              }
              disabled={isSubmitting}
            >
              <option value="">No minimum requirement</option>
              {EDUCATION_LEVEL_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField
            label="Required certifications and credentials"
            htmlFor="job-certifications"
            hint="Enter one certification per line, such as AWS Certified Solutions Architect or PMP."
            error={errors.required_certifications}
          >
            <Textarea
              id="job-certifications"
              name="required_certifications"
              rows={4}
              placeholder={"AWS Certified Solutions Architect\nPMP"}
              value={values.required_certifications}
              onChange={(event) =>
                updateScalar("required_certifications", event.target.value)
              }
              hasError={Boolean(errors.required_certifications)}
              aria-describedby={
                errors.required_certifications
                  ? "job-certifications-error"
                  : "job-certifications-hint"
              }
              disabled={isSubmitting}
            />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Required skills</CardTitle>
          <CardDescription>
            Must-have skills used as the primary signal in candidate matching.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SkillsEditor
            kind="required"
            label="Required skills"
            rows={values.required_skills}
            rowErrors={errors.required_skill_rows}
            onChange={(index, patch) => updateSkill("required", index, patch)}
            onAdd={() => addSkill("required")}
            onRemove={(index) => removeSkill("required", index)}
            disabled={isSubmitting}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Preferred skills</CardTitle>
          <CardDescription>
            Nice-to-have skills that strengthen a candidate match score.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SkillsEditor
            kind="preferred"
            label="Preferred skills"
            rows={values.preferred_skills}
            rowErrors={errors.preferred_skill_rows}
            onChange={(index, patch) => updateSkill("preferred", index, patch)}
            onAdd={() => addSkill("preferred")}
            onRemove={(index) => removeSkill("preferred", index)}
            disabled={isSubmitting}
          />
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={handleCancel}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          isLoading={isSubmitting}
          leftIcon={<Save className="h-4 w-4" aria-hidden="true" />}
        >
          {isSubmitting
            ? mode === "create"
              ? "Creating job..."
              : "Saving changes..."
            : mode === "create"
              ? "Create job"
              : "Save changes"}
        </Button>
      </div>

      <ConfirmDialog
        open={showDiscardConfirm}
        title="Discard unsaved changes?"
        description="You have unsaved changes to this job. Leaving this page will discard them."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        onConfirm={() => {
          setShowDiscardConfirm(false);
          onCancel();
        }}
        onCancel={() => setShowDiscardConfirm(false)}
        variant="danger"
      />
    </form>
  );
}
