"use client";

import * as React from "react";
import { CalendarPlus, Save } from "lucide-react";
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
  const [interviewerNotice, setInterviewerNotice] = React.useState<
    string | null
  >(null);
  const [discardConfirmOpen, setDiscardConfirmOpen] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const wasOpenRef = React.useRef(false);
  const initializedKeyRef = React.useRef<string | null>(null);
  const initialSnapshotRef = React.useRef<string>("");

  const currentSnapshot = JSON.stringify({
    title,
    jobId,
    candidateId,
    interviewRound,
    interviewType,
    scheduledLocal,
    durationMinutes,
    interviewerId,
    locationOrLink,
    notes,
  });
  const isDirty = open && currentSnapshot !== initialSnapshotRef.current;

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
    if (!open) {
      wasOpenRef.current = false;
      initializedKeyRef.current = null;
      setDiscardConfirmOpen(false);
      setInterviewerNotice(null);
      return;
    }

    const sessionKey = editingInterview
      ? `edit:${editingInterview.id}`
      : `new:${defaultJobId}:${defaultCandidateId}`;
    if (wasOpenRef.current && initializedKeyRef.current === sessionKey) {
      return;
    }

    wasOpenRef.current = true;
    initializedKeyRef.current = sessionKey;
    setError(null);
    setInterviewerNotice(null);
    setDiscardConfirmOpen(false);
    setSelectedTemplateId("");
    setAppliedTemplateName(null);
    submittingRef.current = false;

    if (editingInterview) {
      const nextScheduled = toDatetimeLocalValue(editingInterview.scheduled_at);
      const nextDuration = String(editingInterview.duration_minutes);
      const nextInterviewer = editingInterview.interviewer_user_id ?? "";
      const nextLocation = editingInterview.location_or_link ?? "";
      const nextNotes = editingInterview.notes ?? "";
      setTitle(editingInterview.title);
      setJobId(editingInterview.job_id);
      setCandidateId(editingInterview.candidate_id);
      setInterviewRound(editingInterview.interview_round);
      setInterviewType(editingInterview.interview_type);
      setScheduledLocal(nextScheduled);
      setDurationMinutes(nextDuration);
      setInterviewerId(nextInterviewer);
      setLocationOrLink(nextLocation);
      setNotes(nextNotes);
      initialSnapshotRef.current = JSON.stringify({
        title: editingInterview.title,
        jobId: editingInterview.job_id,
        candidateId: editingInterview.candidate_id,
        interviewRound: editingInterview.interview_round,
        interviewType: editingInterview.interview_type,
        scheduledLocal: nextScheduled,
        durationMinutes: nextDuration,
        interviewerId: nextInterviewer,
        locationOrLink: nextLocation,
        notes: nextNotes,
      });
    } else {
      const nextScheduled = defaultFutureDatetime();
      const nextInterviewer = members[0]?.id ?? "";
      setTitle("");
      setJobId(defaultJobId);
      setCandidateId(defaultCandidateId);
      setInterviewRound("screening");
      setInterviewType("video");
      setScheduledLocal(nextScheduled);
      setDurationMinutes("60");
      setInterviewerId(nextInterviewer);
      setLocationOrLink("");
      setNotes("");
      initialSnapshotRef.current = JSON.stringify({
        title: "",
        jobId: defaultJobId,
        candidateId: defaultCandidateId,
        interviewRound: "screening",
        interviewType: "video",
        scheduledLocal: nextScheduled,
        durationMinutes: "60",
        interviewerId: nextInterviewer,
        locationOrLink: "",
        notes: "",
      });
    }
  }, [open, editingInterview, defaultJobId, defaultCandidateId, members]);

  // Preserve valid selected interviewer; clear and inform only if removed from available members.
  React.useEffect(() => {
    if (!open || !interviewerId || members.length === 0) return;
    const stillValid = members.some((member) => member.id === interviewerId);
    if (!stillValid) {
      setInterviewerId("");
      setInterviewerNotice(
        "The previously selected interviewer is no longer available. Choose another interviewer or leave default."
      );
    }
  }, [open, interviewerId, members]);

  function requestClose() {
    if (isSubmitting) return;
    if (isDirty) {
      setDiscardConfirmOpen(true);
      return;
    }
    onClose();
  }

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
      setError("Please select a job.");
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

    if (
      interviewerId &&
      members.length > 0 &&
      !members.some((member) => member.id === interviewerId)
    ) {
      setInterviewerId("");
      setError(
        "The selected interviewer is no longer available. Please select a valid interviewer."
      );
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
      setDiscardConfirmOpen(false);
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
    <>
    <Dialog
      open={open}
      onClose={requestClose}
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
            onClick={requestClose}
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
            name="title"
            value={title}
            maxLength={200}
            placeholder="e.g. Technical Deep Dive — Backend"
            onChange={(event) => setTitle(event.target.value)}
            disabled={isSubmitting}
          />
        </FormField>

        {!isEditing ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Job" htmlFor="interview-job" required>
              <Select
                id="interview-job"
                name="job_id"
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
                name="candidate_id"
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
              name="interview_round"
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
              name="interview_type"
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
              name="scheduled_at"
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
              name="duration_minutes"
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

        <FormField
          label="Interviewer"
          htmlFor="interview-interviewer"
          hint={interviewerNotice ?? undefined}
        >
          <Select
            id="interview-interviewer"
            name="interviewer_user_id"
            value={interviewerId}
            onChange={(event) => {
              setInterviewerId(event.target.value);
              if (interviewerNotice) setInterviewerNotice(null);
            }}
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
            name="location_or_link"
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
                name="interview_template_id"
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
            name="notes"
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
    <ConfirmDialog
      open={discardConfirmOpen}
      title="Discard unsaved changes?"
      description="Your interview details haven't been saved yet. Closing now will discard them."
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
