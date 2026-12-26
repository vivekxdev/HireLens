"use client";

import * as React from "react";
import { MessageSquarePlus, Star } from "lucide-react";
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Select,
  Textarea,
  useToast,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { interviewsApi } from "@/lib/api/services";
import { RECOMMENDATION_OPTIONS } from "@/lib/interviews/labels";
import type {
  InterviewFeedbackRead,
  InterviewRead,
  InterviewRecommendation,
} from "@/lib/types/api";
import { cn } from "@/lib/utils";

function RatingField({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (next: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-text-body">
          {label}
        </label>
        <span className="text-xs font-semibold text-brand-700 tabular-nums">
          {value} / 5
        </span>
      </div>
      <div
        id={id}
        role="radiogroup"
        aria-label={label}
        className="flex items-center gap-1.5"
      >
        {[1, 2, 3, 4, 5].map((score) => {
          const active = score <= value;
          return (
            <button
              key={score}
              type="button"
              role="radio"
              aria-checked={value === score}
              aria-label={`${label}: ${score} out of 5`}
              disabled={disabled}
              onClick={() => onChange(score)}
              className={cn(
                "flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border transition-colors duration-[var(--hl-duration-fast)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)] disabled:cursor-not-allowed disabled:opacity-50",
                active
                  ? "border-brand-300 bg-brand-50 text-brand-600"
                  : "border-border-subtle bg-surface text-text-muted hover:border-border-strong hover:text-text-body"
              )}
            >
              <Star
                className={cn("h-4 w-4", active && "fill-brand-500")}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function InterviewFeedbackDialog({
  open,
  interview,
  onClose,
  onSubmitted,
}: {
  open: boolean;
  interview: InterviewRead | null;
  onClose: () => void;
  onSubmitted: (feedback: InterviewFeedbackRead) => void;
}) {
  const { toast } = useToast();

  const [technical, setTechnical] = React.useState(3);
  const [communication, setCommunication] = React.useState(3);
  const [problemSolving, setProblemSolving] = React.useState(3);
  const [overall, setOverall] = React.useState(3);
  const [recommendation, setRecommendation] =
    React.useState<InterviewRecommendation>("neutral");
  const [strengths, setStrengths] = React.useState("");
  const [weaknesses, setWeaknesses] = React.useState("");
  const [comments, setComments] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);

  React.useEffect(() => {
    if (!open) return;
    setTechnical(3);
    setCommunication(3);
    setProblemSolving(3);
    setOverall(3);
    setRecommendation("neutral");
    setStrengths("");
    setWeaknesses("");
    setComments("");
    setError(null);
    submittingRef.current = false;
  }, [open, interview?.id]);

  if (!interview) return null;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!interview || submittingRef.current) return;
    setError(null);
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const saved = await interviewsApi.submitFeedback(interview.id, {
        technical_skills_rating: technical,
        communication_rating: communication,
        problem_solving_rating: problemSolving,
        overall_rating: overall,
        strengths: strengths.trim() || null,
        weaknesses: weaknesses.trim() || null,
        comments: comments.trim() || null,
        recommendation,
      });
      toast({
        variant: "success",
        title: "Feedback submitted",
        description: `Scorecard saved for ${interview.title}.`,
      });
      onSubmitted(saved);
      onClose();
    } catch (err) {
      setError(
        getReadableErrorMessage(
          err,
          "Unable to submit interview feedback."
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
      title="Submit interview feedback"
      description={`${interview.title} · ${interview.candidate_name ?? interview.candidate_email ?? "Unnamed candidate"}`}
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
            form="interview-feedback-form"
            isLoading={isSubmitting}
            leftIcon={
              <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
            }
          >
            Submit feedback
          </Button>
        </>
      }
    >
      <form
        id="interview-feedback-form"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="space-y-5"
      >
        {error ? (
          <Alert variant="danger" title="Could not submit feedback">
            {error}
          </Alert>
        ) : null}

        <div className="grid gap-4 rounded-[var(--radius-card)] border border-border-subtle bg-surface-subtle/70 p-4 sm:grid-cols-2">
          <RatingField
            id="rating-technical"
            label="Technical skills"
            value={technical}
            onChange={setTechnical}
            disabled={isSubmitting}
          />
          <RatingField
            id="rating-communication"
            label="Communication"
            value={communication}
            onChange={setCommunication}
            disabled={isSubmitting}
          />
          <RatingField
            id="rating-problem-solving"
            label="Problem solving"
            value={problemSolving}
            onChange={setProblemSolving}
            disabled={isSubmitting}
          />
          <RatingField
            id="rating-overall"
            label="Overall rating"
            value={overall}
            onChange={setOverall}
            disabled={isSubmitting}
          />
        </div>

        <FormField
          label="Overall recommendation"
          htmlFor="feedback-recommendation"
          required
        >
          <Select
            id="feedback-recommendation"
            name="recommendation"
            value={recommendation}
            onChange={(event) =>
              setRecommendation(event.target.value as InterviewRecommendation)
            }
            disabled={isSubmitting}
          >
            {RECOMMENDATION_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Strengths" htmlFor="feedback-strengths">
            <Textarea
              id="feedback-strengths"
              name="strengths"
              rows={3}
              maxLength={3000}
              placeholder="Key signals and strengths observed..."
              value={strengths}
              onChange={(event) => setStrengths(event.target.value)}
              disabled={isSubmitting}
            />
          </FormField>

          <FormField label="Areas to improve" htmlFor="feedback-weaknesses">
            <Textarea
              id="feedback-weaknesses"
              name="weaknesses"
              rows={3}
              maxLength={3000}
              placeholder="Gaps or concerns to probe further..."
              value={weaknesses}
              onChange={(event) => setWeaknesses(event.target.value)}
              disabled={isSubmitting}
            />
          </FormField>
        </div>

        <FormField label="Written comments" htmlFor="feedback-comments">
          <Textarea
            id="feedback-comments"
            name="comments"
            rows={4}
            maxLength={4000}
            placeholder="Detailed interview notes and hiring context..."
            value={comments}
            onChange={(event) => setComments(event.target.value)}
            disabled={isSubmitting}
          />
        </FormField>
      </form>
    </Dialog>
  );
}
