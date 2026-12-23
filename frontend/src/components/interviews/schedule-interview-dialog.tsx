"use client";

import * as React from "react";
import { CalendarPlus, Save } from "lucide-react";
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Input,
  Select,
  Textarea,
  useToast,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { interviewsApi, templatesApi } from "@/lib/api/services";
import {
  INTERVIEW_ROUND_OPTIONS,
  INTERVIEW_TYPE_OPTIONS,
  toDatetimeLocalValue,
  toIsoWithTimezone,
} from "@/lib/interviews/labels";
import { getInterviewTemplateMetadata } from "@/lib/templates/labels";
import type {
  InterviewMemberRead,
  InterviewRead,
  InterviewRound,
  InterviewType,
  TemplateRead,
} from "@/lib/types/api";

export interface SimpleOption {
  id: string;
  label: string;
  sublabel?: string | null;
}

export interface ScheduleInterviewDialogProps {
  open: boolean;
  onClose: () => void;
  onSaved: (interview: InterviewRead) => void;
  editingInterview?: InterviewRead | null;
  jobs: SimpleOption[];
  candidates: SimpleOption[];
  members: InterviewMemberRead[];
  defaultJobId?: string;
  defaultCandidateId?: string;
}

function defaultFutureDatetime(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  return toDatetimeLocalValue(d.toISOString());
}

export function ScheduleInterviewDialog({
  open,
  onClose,
  onSaved,
  editingInterview = null,
  jobs,
  candidates,
  members,
  defaultJobId = "",
  defaultCandidateId = "",
}: ScheduleInterviewDialogProps) {
  const { toast } = useToast();
  const isEditing = Boolean(editingInterview);

  const [title, setTitle] = React.useState("");
  const [jobId, setJobId] = React.useState("");
  const [candidateId, setCandidateId] = React.useState("");
  const [interviewRound, setInterviewRound] =
    React.useState<InterviewRound>("screening");
  const [interviewType, setInterviewType] =
    React.useState<InterviewType>("video");
  const [scheduledLocal, setScheduledLocal] = React.useState("");
  const [durationMinutes, setDurationMinutes] = React.useState("60");
  const [interviewerId, setInterviewerId] = React.useState("");
  const [locationOrLink, setLocationOrLink] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [interviewTemplates, setInterviewTemplates] = React.useState<
    TemplateRead[]
  >([]);
  const [selectedTemplateId, setSelectedTemplateId] = React.useState("");
  const [appliedTemplateName, setAppliedTemplateName] = React.useState<
    string | null
  >(null);
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);

  React.useEffect(() => {
    if (!open || isEditing) return;
    if (typeof templatesApi?.list !== "function") return;
    const controller = new AbortController();
    templatesApi
      .list({ category: "interview", page_size: 50 }, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res && Array.isArray(res.items)) {
          setInterviewTemplates(res.items);
        }
      })
      .catch(() => {
        // Optional helper: scheduling continues normally if templates cannot load
      });
    return () => controller.abort();
  }, [open, isEditing]);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setSelectedTemplateId("");
    setAppliedTemplateName(null);
    submittingRef.current = false;
    if (editingInterview) {
      setTitle(editingInterview.title);
      setJobId(editingInterview.job_id);
      setCandidateId(editingInterview.candidate_id);
      setInterviewRound(editingInterview.interview_round);
      setInterviewType(editingInterview.interview_type);
      setScheduledLocal(toDatetimeLocalValue(editingInterview.scheduled_at));
      setDurationMinutes(String(editingInterview.duration_minutes));
      setInterviewerId(editingInterview.interviewer_user_id ?? "");
      setLocationOrLink(editingInterview.location_or_link ?? "");
      setNotes(editingInterview.notes ?? "");
    } else {
      setTitle("");
      setJobId(defaultJobId);
      setCandidateId(defaultCandidateId);
      setInterviewRound("screening");
      setInterviewType("video");
      setScheduledLocal(defaultFutureDatetime());
      setDurationMinutes("60");
      setInterviewerId(members[0]?.id ?? "");
      setLocationOrLink("");
      setNotes("");
    }
  }, [open, editingInterview, defaultJobId, defaultCandidateId, members]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    setError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Interview title is required.");
      return;
    }
    if (!isEditing && !jobId) {
      setError("Please select a job requisition.");
      return;
    }
    if (!isEditing && !candidateId) {
      setError("Please select a candidate.");
      return;
    }
    const iso = toIsoWithTimezone(scheduledLocal);
    if (!iso) {
      setError("Please provide a valid date and time.");
      return;
    }
    const durationNum = Number(durationMinutes);
    if (
      !Number.isInteger(durationNum) ||
      durationNum < 15 ||
      durationNum > 480
    ) {
      setError("Duration must be between 15 and 480 minutes.");
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      let saved: InterviewRead;
      if (editingInterview) {
        saved = await interviewsApi.update(editingInterview.id, {
          title: trimmedTitle,
          interview_round: interviewRound,
          interview_type: interviewType,
          scheduled_at: iso,
          duration_minutes: durationNum,
          interviewer_user_id: interviewerId || null,
          location_or_link: locationOrLink.trim() || null,
          notes: notes.trim() || null,
        });
        toast({
          variant: "success",
          title: "Interview updated",
          description: `${saved.title} has been updated.`,
        });
      } else {
        saved = await interviewsApi.create({
          candidate_id: candidateId,
          job_id: jobId,
          title: trimmedTitle,
          interview_round: interviewRound,
          interview_type: interviewType,
          scheduled_at: iso,
          duration_minutes: durationNum,
          interviewer_user_id: interviewerId || null,
          location_or_link: locationOrLink.trim() || null,
          notes: notes.trim() || null,
        });
        toast({
          variant: "success",
          title: "Interview scheduled",
          description: `${saved.title} is scheduled.`,
        });
      }
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(
        getReadableErrorMessage(
          err,
          isEditing
            ? "Unable to update interview."
            : "Unable to schedule interview."
        )
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      disableClose={isSubmitting}
      size="lg"
      title={isEditing ? "Reschedule / edit interview" : "Schedule interview"}
      description={
        isEditing
          ? "Update interview time, round, interviewer, or meeting details."
          : "Schedule a new interview linked to an active job and candidate."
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
            form="schedule-interview-form"
            isLoading={isSubmitting}
            leftIcon={
              isEditing ? (
                <Save className="h-4 w-4" aria-hidden="true" />
              ) : (
                <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              )
            }
          >
            {isEditing ? "Save changes" : "Schedule interview"}
          </Button>
        </>
      }
    >
      <form
        id="schedule-interview-form"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="space-y-4"
      >
        {error ? (
          <Alert variant="danger" title="Could not save interview">
            {error}
          </Alert>
        ) : null}

        <FormField label="Interview title" htmlFor="interview-title" required>
          <Input
            id="interview-title"
            value={title}
            maxLength={200}
            placeholder="e.g. Technical Deep Dive — Backend"
            onChange={(event) => setTitle(event.target.value)}
            disabled={isSubmitting}
          />
        </FormField>

        {!isEditing ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Job requisition" htmlFor="interview-job" required>
              <Select
                id="interview-job"
                value={jobId}
                onChange={(event) => setJobId(event.target.value)}
                disabled={isSubmitting || Boolean(defaultJobId)}
              >
                <option value="">Select a job...</option>
                {jobs.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField label="Candidate" htmlFor="interview-candidate" required>
              <Select
                id="interview-candidate"
                value={candidateId}
                onChange={(event) => setCandidateId(event.target.value)}
                disabled={isSubmitting || Boolean(defaultCandidateId)}
              >
                <option value="">Select a candidate...</option>
                {candidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.label}
                    {candidate.sublabel ? ` (${candidate.sublabel})` : ""}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Interview round" htmlFor="interview-round" required>
            <Select
              id="interview-round"
              value={interviewRound}
              onChange={(event) =>
                setInterviewRound(event.target.value as InterviewRound)
              }
              disabled={isSubmitting}
            >
              {INTERVIEW_ROUND_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label="Interview type" htmlFor="interview-type" required>
            <Select
              id="interview-type"
              value={interviewType}
              onChange={(event) =>
                setInterviewType(event.target.value as InterviewType)
              }
              disabled={isSubmitting}
            >
              {INTERVIEW_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <FormField
            label="Date & time"
            htmlFor="interview-datetime"
            required
            className="sm:col-span-2"
          >
            <Input
              id="interview-datetime"
              type="datetime-local"
              value={scheduledLocal}
              onChange={(event) => setScheduledLocal(event.target.value)}
              disabled={isSubmitting}
            />
          </FormField>

          <FormField
            label="Duration (min)"
            htmlFor="interview-duration"
            required
          >
            <Input
              id="interview-duration"
              type="number"
              min={15}
              max={480}
              step={15}
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(event.target.value)}
              disabled={isSubmitting}
            />
          </FormField>
        </div>

        <FormField label="Interviewer" htmlFor="interview-interviewer">
          <Select
            id="interview-interviewer"
            value={interviewerId}
            onChange={(event) => setInterviewerId(event.target.value)}
            disabled={isSubmitting}
          >
            <option value="">Assign to me (default)</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.email} ({member.role})
              </option>
            ))}
          </Select>
        </FormField>

        <FormField
          label="Meeting link or location"
          htmlFor="interview-location"
          hint="Optional video conference URL or office room."
        >
          <Input
            id="interview-location"
            value={locationOrLink}
            maxLength={500}
            placeholder="https://meet.example.com/... or Room 4B"
            onChange={(event) => setLocationOrLink(event.target.value)}
            disabled={isSubmitting}
          />
        </FormField>

        {!isEditing && interviewTemplates.length > 0 ? (
          <div className="space-y-2 rounded-[var(--radius-control)] border border-border-subtle bg-canvas p-3">
            <label
              htmlFor="interview-template-select"
              className="block text-xs font-medium text-text-secondary"
            >
              Optional: Apply an interview template
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select
                id="interview-template-select"
                value={selectedTemplateId}
                onChange={(event) => setSelectedTemplateId(event.target.value)}
                disabled={isSubmitting}
                className="flex-1"
              >
                <option value="">Choose an interview template...</option>
                {interviewTemplates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id}>
                    {tpl.name}
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!selectedTemplateId || isSubmitting}
                onClick={() => {
                  const tpl = interviewTemplates.find(
                    (item) => item.id === selectedTemplateId
                  );
                  if (!tpl) return;
                  const meta = getInterviewTemplateMetadata(tpl.metadata);
                  setNotes(tpl.content);
                  if (meta.interviewRound) {
                    setInterviewRound(meta.interviewRound);
                  }
                  if (meta.durationMinutes !== null) {
                    setDurationMinutes(String(meta.durationMinutes));
                  }
                  setAppliedTemplateName(tpl.name);
                }}
              >
                Apply template
              </Button>
            </div>
            {appliedTemplateName ? (
              <p className="text-xs text-brand-700">
                Applied template: {appliedTemplateName}
              </p>
            ) : null}
          </div>
        ) : null}

        <FormField
          label="Preparation notes / agenda"
          htmlFor="interview-notes"
        >
          <Textarea
            id="interview-notes"
            value={notes}
            maxLength={2000}
            rows={3}
            placeholder="Optional topics, panel instructions, or prep context..."
            onChange={(event) => setNotes(event.target.value)}
            disabled={isSubmitting}
          />
        </FormField>
      </form>
    </Dialog>
  );
}
