"use client";

import * as React from "react";
import { Plus, Save } from "lucide-react";
import {
  Alert,
  Button,
  ConfirmDialog,
  Dialog,
  FormField,
  Input,
  Select,
  Textarea,
  useToast,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { templatesApi } from "@/lib/api/services";
import { INTERVIEW_ROUND_OPTIONS } from "@/lib/interviews/labels";
import {
  ALLOWED_EMAIL_PLACEHOLDER_KEYS,
  ALLOWED_EMAIL_PLACEHOLDERS,
  extractTemplatePlaceholders,
  getInterviewTemplateMetadata,
  getJobTemplateMetadata,
  TEMPLATE_CATEGORY_OPTIONS,
} from "@/lib/templates/labels";
import type {
  InterviewRound,
  TemplateCategory,
  TemplateRead,
} from "@/lib/types/api";

export interface TemplateFormDialogProps {
  open: boolean;
  onClose: () => void;
  onSaved: (template: TemplateRead) => void;
  editingTemplate?: TemplateRead | null;
  defaultCategory?: TemplateCategory;
}

export function TemplateFormDialog({
  open,
  onClose,
  onSaved,
  editingTemplate = null,
  defaultCategory = "job_description",
}: TemplateFormDialogProps) {
  const { toast } = useToast();
  const isEditing = Boolean(editingTemplate);

  const [name, setName] = React.useState("");
  const [category, setCategory] =
    React.useState<TemplateCategory>(defaultCategory);
  const [description, setDescription] = React.useState("");
  const [subject, setSubject] = React.useState("");
  const [content, setContent] = React.useState("");

  // Optional structured metadata per category
  const [department, setDepartment] = React.useState("");
  const [requiredSkillsText, setRequiredSkillsText] = React.useState("");
  const [interviewRound, setInterviewRound] = React.useState<
    InterviewRound | ""
  >("");
  const [durationMinutes, setDurationMinutes] = React.useState("");

  const [error, setError] = React.useState<string | null>(null);
  const [discardConfirmOpen, setDiscardConfirmOpen] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const contentRef = React.useRef<HTMLTextAreaElement | null>(null);
  const initialSnapshotRef = React.useRef("");

  const isDirty =
    open &&
    JSON.stringify({
      name,
      category,
      description,
      subject,
      content,
      department,
      requiredSkillsText,
      interviewRound,
      durationMinutes,
    }) !== initialSnapshotRef.current;

  React.useEffect(() => {
    if (!open) {
      setDiscardConfirmOpen(false);
      return;
    }
    setError(null);
    setDiscardConfirmOpen(false);
    submittingRef.current = false;

    if (editingTemplate) {
      const nextDesc = editingTemplate.description ?? "";
      const nextSubject = editingTemplate.subject ?? "";
      const jobMeta = getJobTemplateMetadata(editingTemplate.metadata);
      const nextSkills = jobMeta.requiredSkills.join(", ");
      const interviewMeta = getInterviewTemplateMetadata(
        editingTemplate.metadata
      );
      const nextDuration =
        interviewMeta.durationMinutes !== null
          ? String(interviewMeta.durationMinutes)
          : "";
      setName(editingTemplate.name);
      setCategory(editingTemplate.category);
      setDescription(nextDesc);
      setSubject(nextSubject);
      setContent(editingTemplate.content);
      setDepartment(jobMeta.department);
      setRequiredSkillsText(nextSkills);
      setInterviewRound(interviewMeta.interviewRound);
      setDurationMinutes(nextDuration);
      initialSnapshotRef.current = JSON.stringify({
        name: editingTemplate.name,
        category: editingTemplate.category,
        description: nextDesc,
        subject: nextSubject,
        content: editingTemplate.content,
        department: jobMeta.department,
        requiredSkillsText: nextSkills,
        interviewRound: interviewMeta.interviewRound,
        durationMinutes: nextDuration,
      });
    } else {
      setName("");
      setCategory(defaultCategory);
      setDescription("");
      setSubject("");
      setContent("");
      setDepartment("");
      setRequiredSkillsText("");
      setInterviewRound("");
      setDurationMinutes("");
      initialSnapshotRef.current = JSON.stringify({
        name: "",
        category: defaultCategory,
        description: "",
        subject: "",
        content: "",
        department: "",
        requiredSkillsText: "",
        interviewRound: "",
        durationMinutes: "",
      });
    }
  }, [open, editingTemplate, defaultCategory]);

  function requestClose() {
    if (isSubmitting) return;
    if (isDirty) {
      setDiscardConfirmOpen(true);
      return;
    }
    onClose();
  }

  const detectedPlaceholders = React.useMemo(() => {
    if (category !== "email") return [];
    return extractTemplatePlaceholders(`${subject}\n${content}`);
  }, [category, subject, content]);

  const unknownPlaceholders = React.useMemo(
    () =>
      detectedPlaceholders.filter(
        (key) => !ALLOWED_EMAIL_PLACEHOLDER_KEYS.has(key)
      ),
    [detectedPlaceholders]
  );

  function insertPlaceholder(key: string) {
    const token = `{{${key}}}`;
    const el = contentRef.current;
    if (!el) {
      setContent((prev) => (prev ? `${prev} ${token}` : token));
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const next = `${content.slice(0, start)}${token}${content.slice(end)}`;
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + token.length;
      el.setSelectionRange(cursor, cursor);
    });
  }

  function buildMetadata(): Record<string, unknown> {
    const base: Record<string, unknown> = editingTemplate
      ? { ...editingTemplate.metadata }
      : {};

    if (category === "job_description") {
      const trimmedDept = department.trim();
      if (trimmedDept) {
        base.department = trimmedDept;
      } else {
        delete base.department;
      }
      const skills = requiredSkillsText
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      if (skills.length > 0) {
        base.required_skills = skills;
      } else {
        delete base.required_skills;
      }
      delete base.interview_round;
      delete base.duration_minutes;
    } else if (category === "interview") {
      if (interviewRound) {
        base.interview_round = interviewRound;
      } else {
        delete base.interview_round;
      }
      const trimmedDur = durationMinutes.trim();
      if (trimmedDur) {
        base.duration_minutes = Number(trimmedDur);
      } else {
        delete base.duration_minutes;
      }
      delete base.department;
      delete base.required_skills;
    } else {
      delete base.department;
      delete base.required_skills;
      delete base.interview_round;
      delete base.duration_minutes;
    }

    return base;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    setError(null);

    const trimmedName = name.trim();
    const trimmedContent = content.trim();
    const trimmedSubject = subject.trim();
    const trimmedDesc = description.trim();

    if (!trimmedName) {
      setError("Template name is required.");
      return;
    }
    if (!trimmedContent) {
      setError("Template content is required.");
      return;
    }
    if (category === "email") {
      if (!trimmedSubject) {
        setError("Email templates require a subject line.");
        return;
      }
      if (unknownPlaceholders.length > 0) {
        setError(
          `Unsupported email placeholders: ${unknownPlaceholders.join(", ")}. Use only the allowed placeholders listed below.`
        );
        return;
      }
    }
    if (category === "interview" && durationMinutes.trim()) {
      const parsed = Number(durationMinutes.trim());
      if (!Number.isInteger(parsed) || parsed < 15 || parsed > 480) {
        setError("Interview duration must be a whole number between 15 and 480 minutes.");
        return;
      }
    }

    const metadata = buildMetadata();
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      let saved: TemplateRead;
      if (editingTemplate) {
        saved = await templatesApi.update(editingTemplate.id, {
          name: trimmedName,
          category,
          description: trimmedDesc || null,
          subject: category === "email" ? trimmedSubject : null,
          content: trimmedContent,
          metadata,
        });
        toast({
          variant: "success",
          title: "Template updated",
          description: `${saved.name} has been saved.`,
        });
      } else {
        saved = await templatesApi.create({
          name: trimmedName,
          category,
          description: trimmedDesc || null,
          subject: category === "email" ? trimmedSubject : null,
          content: trimmedContent,
          metadata,
        });
        toast({
          variant: "success",
          title: "Template created",
          description: `${saved.name} is ready to reuse.`,
        });
      }
      onSaved(saved);
      setDiscardConfirmOpen(false);
      onClose();
    } catch (err) {
      setError(
        getReadableErrorMessage(
          err,
          isEditing
            ? "Unable to update template. Please try again."
            : "Unable to create template. Please try again."
        )
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <>
    <Dialog
      open={open}
      onClose={requestClose}
      disableClose={isSubmitting}
      size="lg"
      title={isEditing ? "Edit template" : "Create template"}
      description={
        isEditing
          ? "Update template wording, category, or optional defaults."
          : "Create a reusable job description, email draft, or interview guide template."
      }
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="template-form"
            isLoading={isSubmitting}
            leftIcon={
              isEditing ? (
                <Save className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Plus className="h-4 w-4" aria-hidden="true" />
              )
            }
          >
            {isEditing ? "Save changes" : "Create template"}
          </Button>
        </>
      }
    >
      <form
        id="template-form"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="space-y-4"
      >
        {error ? (
          <Alert variant="danger" title="Could not save template">
            {error}
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Template name" htmlFor="template-name" required>
            <Input
              id="template-name"
              name="name"
              value={name}
              maxLength={200}
              placeholder={
                category === "job_description"
                  ? "e.g. Senior Backend Engineer"
                  : category === "email"
                    ? "e.g. Technical Interview Invite"
                    : "e.g. System Design Rubric"
              }
              onChange={(event) => setName(event.target.value)}
              disabled={isSubmitting}
            />
          </FormField>

          <FormField label="Category" htmlFor="template-category" required>
            <Select
              id="template-category"
              name="category"
              value={category}
              onChange={(event) =>
                setCategory(event.target.value as TemplateCategory)
              }
              disabled={isSubmitting}
            >
              {TEMPLATE_CATEGORY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        <FormField
          label="Description"
          htmlFor="template-description"
          hint="Optional summary shown in the templates directory."
        >
          <Input
            id="template-description"
            name="description"
            value={description}
            maxLength={500}
            placeholder="When should recruiters use this template?"
            onChange={(event) => setDescription(event.target.value)}
            disabled={isSubmitting}
          />
        </FormField>

        {category === "email" ? (
          <FormField label="Email subject" htmlFor="template-subject" required>
            <Input
              id="template-subject"
              name="subject"
              value={subject}
              maxLength={255}
              placeholder="e.g. Interview invitation for {{job_title}}"
              onChange={(event) => setSubject(event.target.value)}
              disabled={isSubmitting}
            />
          </FormField>
        ) : null}

        {category === "job_description" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Default department"
              htmlFor="template-department"
              hint="Optional. Prefills the new job form."
            >
              <Input
                id="template-department"
                name="department"
                value={department}
                maxLength={100}
                placeholder="e.g. Engineering"
                onChange={(event) => setDepartment(event.target.value)}
                disabled={isSubmitting}
              />
            </FormField>

            <FormField
              label="Default required skills"
              htmlFor="template-required-skills"
              hint="Optional, comma-separated."
            >
              <Input
                id="template-required-skills"
                name="required_skills"
                value={requiredSkillsText}
                placeholder="e.g. Python, FastAPI, PostgreSQL"
                onChange={(event) => setRequiredSkillsText(event.target.value)}
                disabled={isSubmitting}
              />
            </FormField>
          </div>
        ) : null}

        {category === "interview" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Default interview round"
              htmlFor="template-interview-round"
              hint="Optional. Prefills schedule dialog."
            >
              <Select
                id="template-interview-round"
                name="interview_round"
                value={interviewRound}
                onChange={(event) =>
                  setInterviewRound(event.target.value as InterviewRound | "")
                }
                disabled={isSubmitting}
              >
                <option value="">No default round</option>
                {INTERVIEW_ROUND_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField
              label="Default duration (min)"
              htmlFor="template-duration"
              hint="Optional (15–480 minutes)."
            >
              <Input
                id="template-duration"
                name="duration_minutes"
                type="number"
                min={15}
                max={480}
                step={15}
                value={durationMinutes}
                placeholder="60"
                onChange={(event) => setDurationMinutes(event.target.value)}
                disabled={isSubmitting}
              />
            </FormField>
          </div>
        ) : null}

        <FormField
          label={
            category === "job_description"
              ? "Job description content"
              : category === "email"
                ? "Email body"
                : "Interview guide / rubric"
          }
          htmlFor="template-content"
          required
          hint={
            category === "email"
              ? "Click any placeholder below to insert it at the cursor. Emails are never sent automatically."
              : category === "job_description"
                ? "Used to prefill the job description when creating a new job."
                : "Structured agenda, questions, or rubric inserted into interview notes on demand."
          }
        >
          <Textarea
            ref={contentRef}
            id="template-content"
            name="content"
            value={content}
            maxLength={20000}
            rows={7}
            placeholder={
              category === "job_description"
                ? "Describe responsibilities, impact, and expectations..."
                : category === "email"
                  ? "Hi {{candidate_name}},\n\nWe would like to invite you to interview for {{job_title}} on {{interview_date}} at {{interview_time}}..."
                  : "Agenda:\n1. Architecture walkthrough (15 min)\n2. Trade-offs & scalability (25 min)\n3. Candidate questions (10 min)"
            }
            onChange={(event) => setContent(event.target.value)}
            disabled={isSubmitting}
          />
        </FormField>

        {category === "email" ? (
          <div className="space-y-2 rounded-[var(--radius-control)] border border-border-subtle bg-canvas p-3">
            <p className="text-xs font-medium text-text-secondary">
              Allowed email placeholders
            </p>
            <div className="flex flex-wrap gap-1.5">
              {ALLOWED_EMAIL_PLACEHOLDERS.map((placeholder) => (
                <button
                  key={placeholder.key}
                  type="button"
                  onClick={() => insertPlaceholder(placeholder.key)}
                  disabled={isSubmitting}
                  className="rounded-[var(--radius-control)] border border-border-subtle bg-surface px-2 py-1 text-xs font-mono text-brand-700 transition-colors hover:border-brand-300 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50"
                  title={`Insert ${placeholder.label}`}
                >
                  {`{{${placeholder.key}}}`}
                </button>
              ))}
            </div>
            {unknownPlaceholders.length > 0 ? (
              <p className="text-xs font-medium text-danger-700" role="alert">
                Unsupported placeholder(s):{" "}
                {unknownPlaceholders.map((p) => `{{${p}}}`).join(", ")}
              </p>
            ) : null}
          </div>
        ) : null}
      </form>
    </Dialog>
    <ConfirmDialog
      open={discardConfirmOpen}
      title="Discard unsaved changes?"
      description="Your template changes haven't been saved yet. Closing now will discard them."
      confirmLabel="Discard changes"
      cancelLabel="Keep editing"
      variant="danger"
      onCancel={() => setDiscardConfirmOpen(false)}
      onConfirm={() => {
        setDiscardConfirmOpen(false);
        onClose();
      }}
    />
    </>
  );
}
