"use client";

import * as React from "react";
import Link from "next/link";
import {
  Ban,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  MessageSquarePlus,
  Pencil,
  Star,
  User,
  UserX,
  Video,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  ErrorState,
  FormField,
  Skeleton,
  Textarea,
  useToast,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { interviewsApi } from "@/lib/api/services";
import {
  canSubmitFeedback,
  formatDurationMinutes,
  INTERVIEW_ROUND_LABELS,
  INTERVIEW_STATUS_META,
  INTERVIEW_TYPE_LABELS,
  isMeetingUrl,
  RECOMMENDATION_META,
} from "@/lib/interviews/labels";
import type {
  InterviewDetailRead,
  InterviewRead,
} from "@/lib/types/api";
import { formatDateTime } from "@/lib/utils";

function StarScore({ score }: { score: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-text-primary tabular-nums">
      <Star className="h-3.5 w-3.5 fill-brand-500 text-brand-500" aria-hidden="true" />
      {score}/5
    </span>
  );
}

export function InterviewDetailDialog({
  interviewId,
  open,
  currentUserId,
  onClose,
  onReschedule,
  onSubmitFeedback,
  onChanged,
}: {
  interviewId: string | null;
  open: boolean;
  currentUserId?: string | null;
  onClose: () => void;
  onReschedule: (interview: InterviewRead) => void;
  onSubmitFeedback: (interview: InterviewRead) => void;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const [detail, setDetail] = React.useState<InterviewDetailRead | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [isMutating, setIsMutating] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState("");
  const [refreshKey, setRefreshKey] = React.useState(0);

  const loadDetail = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!interviewId || !open) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await interviewsApi.get(interviewId, signal);
        if (signal?.aborted) return;
        setDetail(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        setError(
          getReadableErrorMessage(err, "Unable to load interview details.")
        );
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [interviewId, open]
  );

  React.useEffect(() => {
    setCancelOpen(false);
    setCancelReason("");
    setActionError(null);
    const controller = new AbortController();
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail, refreshKey]);

  async function handleStatusChange(nextStatus: "completed" | "no_show") {
    if (!detail || isMutating) return;
    setActionError(null);
    setIsMutating(true);
    try {
      await interviewsApi.updateStatus(detail.id, { status: nextStatus });
      toast({
        variant: "success",
        title: "Interview status updated",
        description: `Marked as ${INTERVIEW_STATUS_META[nextStatus].label}.`,
      });
      setRefreshKey((k) => k + 1);
      onChanged();
    } catch (err) {
      setActionError(
        getReadableErrorMessage(err, "Unable to update interview status.")
      );
    } finally {
      setIsMutating(false);
    }
  }

  async function handleConfirmCancel() {
    if (!detail || isMutating) return;
    setActionError(null);
    setIsMutating(true);
    try {
      await interviewsApi.cancel(detail.id, {
        reason: cancelReason.trim() || null,
      });
      toast({
        variant: "info",
        title: "Interview cancelled",
        description: `${detail.title} has been cancelled.`,
      });
      setCancelOpen(false);
      setCancelReason("");
      setRefreshKey((k) => k + 1);
      onChanged();
    } catch (err) {
      setActionError(
        getReadableErrorMessage(err, "Unable to cancel interview.")
      );
    } finally {
      setIsMutating(false);
    }
  }

  const alreadyReviewed = Boolean(
    detail &&
      currentUserId &&
      detail.feedback.some((entry) => entry.reviewer_user_id === currentUserId)
  );

  const statusMeta = detail ? INTERVIEW_STATUS_META[detail.status] : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title={detail?.title ?? "Interview details"}
      description={
        detail
          ? `${INTERVIEW_ROUND_LABELS[detail.interview_round]} · ${INTERVIEW_TYPE_LABELS[detail.interview_type]}`
          : "Review scheduling details, actions, and interview feedback."
      }
      footer={
        detail ? (
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {detail.status === "scheduled" ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isMutating}
                    onClick={() => void handleStatusChange("completed")}
                    leftIcon={
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    }
                  >
                    Mark completed
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isMutating}
                    onClick={() => void handleStatusChange("no_show")}
                    leftIcon={
                      <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                    }
                  >
                    Mark no show
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isMutating}
                    onClick={() => onReschedule(detail)}
                    leftIcon={
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    }
                  >
                    Reschedule
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={isMutating}
                    onClick={() => setCancelOpen(true)}
                    leftIcon={
                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                    }
                  >
                    Cancel interview
                  </Button>
                </>
              ) : null}
            </div>

            {canSubmitFeedback(detail.status) && !alreadyReviewed ? (
              <Button
                size="sm"
                onClick={() => onSubmitFeedback(detail)}
                leftIcon={
                  <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                }
              >
                Submit feedback
              </Button>
            ) : alreadyReviewed ? (
              <Badge variant="success" size="sm">
                Feedback submitted
              </Badge>
            ) : null}
          </div>
        ) : null
      }
    >
      {isLoading ? (
        <div className="space-y-4" aria-busy="true">
          <span role="status" className="sr-only">
            Loading interview details...
          </span>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : error ? (
        <ErrorState
          title="Could not load interview"
          description={error}
          onRetry={() => setRefreshKey((k) => k + 1)}
        />
      ) : !detail ? null : (
        <div className="space-y-6">
          {actionError ? (
            <Alert variant="danger" onDismiss={() => setActionError(null)}>
              {actionError}
            </Alert>
          ) : null}

          {cancelOpen ? (
            <div className="space-y-3 rounded-[var(--radius-card)] border border-danger-200 bg-danger-50/70 p-4">
              <p className="text-sm font-semibold text-danger-900">
                Confirm interview cancellation
              </p>
              <FormField
                label="Cancellation reason (optional)"
                htmlFor="interview-cancel-reason"
              >
                <Textarea
                  id="interview-cancel-reason"
                  name="reason"
                  rows={2}
                  maxLength={500}
                  value={cancelReason}
                  onChange={(event) => setCancelReason(event.target.value)}
                  placeholder="Optional reason for cancelling..."
                />
              </FormField>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="danger"
                  isLoading={isMutating}
                  onClick={() => void handleConfirmCancel()}
                >
                  Confirm cancel
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => setCancelOpen(false)}
                >
                  Keep interview
                </Button>
              </div>
            </div>
          ) : null}

          {/* Summary metadata card */}
          <div className="rounded-[var(--radius-card)] border border-border-subtle bg-surface-subtle/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-subtle/70">
              <div className="flex flex-wrap items-center gap-2">
                {statusMeta ? (
                  <Badge variant={statusMeta.variant} dot>
                    {statusMeta.label}
                  </Badge>
                ) : null}
                <Badge variant="neutral">
                  {INTERVIEW_ROUND_LABELS[detail.interview_round]}
                </Badge>
                <Badge variant="neutral">
                  {INTERVIEW_TYPE_LABELS[detail.interview_type]}
                </Badge>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary tabular-nums">
                <Clock className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                {formatDurationMinutes(detail.duration_minutes)}
              </span>
            </div>

            <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
              <div className="flex items-start gap-2.5">
                <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                <div>
                  <dt className="text-xs font-medium text-text-secondary">
                    Scheduled
                  </dt>
                  <dd className="font-semibold text-text-primary tabular-nums">
                    {formatDateTime(detail.scheduled_at)}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <User className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-text-secondary">
                    Candidate
                  </dt>
                  <dd>
                    <Link
                      href={`/candidates/${detail.candidate_id}`}
                      className="font-semibold text-brand-700 hover:underline"
                    >
                      {detail.candidate_name ?? "Unnamed candidate"}
                    </Link>
                    <p className="truncate text-xs text-text-secondary">
                      {detail.candidate_email ?? "Email not extracted"}
                    </p>
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Briefcase className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-text-secondary">
                    Job
                  </dt>
                  <dd>
                    <Link
                      href={`/jobs/${detail.job_id}`}
                      className="font-semibold text-brand-700 hover:underline"
                    >
                      {detail.job_title}
                    </Link>
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <User className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-text-secondary">
                    Interviewer
                  </dt>
                  <dd className="truncate font-medium text-text-primary">
                    {detail.interviewer_email ?? "Unassigned"}
                  </dd>
                </div>
              </div>

              {detail.location_or_link ? (
                <div className="flex items-start gap-2.5 sm:col-span-2">
                  {isMeetingUrl(detail.location_or_link) ? (
                    <Video className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                  ) : (
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <dt className="text-xs font-medium text-text-secondary">
                      Location / meeting link
                    </dt>
                    <dd className="break-all text-sm">
                      {isMeetingUrl(detail.location_or_link) ? (
                        <a
                          href={detail.location_or_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
                        >
                          {detail.location_or_link}
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="font-medium text-text-primary">
                          {detail.location_or_link}
                        </span>
                      )}
                    </dd>
                  </div>
                </div>
              ) : null}
            </dl>

            {detail.notes ? (
              <div className="mt-4 border-t border-border-subtle/70 pt-3">
                <p className="text-xs font-medium text-text-secondary">
                  Preparation notes
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-text-body">
                  {detail.notes}
                </p>
              </div>
            ) : null}

            {detail.cancellation_reason ? (
              <Alert variant="danger" title="Cancellation reason" className="mt-4">
                {detail.cancellation_reason}
              </Alert>
            ) : null}
          </div>

          {/* Feedback history */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-text-primary">
                Interview feedback ({detail.feedback.length})
              </h3>
            </div>

            {detail.feedback.length === 0 ? (
              <div className="rounded-[var(--radius-control)] border border-dashed border-border-strong bg-surface-subtle/60 px-4 py-6 text-center text-sm text-text-secondary">
                No feedback submitted yet for this interview.
              </div>
            ) : (
              <ul className="space-y-3">
                {detail.feedback.map((entry) => {
                  const recMeta = RECOMMENDATION_META[entry.recommendation];
                  return (
                    <li
                      key={entry.id}
                      className="space-y-3 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-4 shadow-[var(--shadow-xs)]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-text-primary">
                            {entry.reviewer_email ?? "Former team member"}
                          </p>
                          <p className="text-[11px] text-text-muted tabular-nums">
                            Submitted {formatDateTime(entry.created_at)}
                          </p>
                        </div>
                        <Badge variant={recMeta.variant} dot>
                          {recMeta.label}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-[var(--radius-control)] border border-border-subtle/70 bg-surface-subtle/60 p-3 sm:grid-cols-4">
                        <div>
                          <p className="text-[11px] text-text-secondary">
                            Technical
                          </p>
                          <StarScore score={entry.technical_skills_rating} />
                        </div>
                        <div>
                          <p className="text-[11px] text-text-secondary">
                            Communication
                          </p>
                          <StarScore score={entry.communication_rating} />
                        </div>
                        <div>
                          <p className="text-[11px] text-text-secondary">
                            Problem solving
                          </p>
                          <StarScore score={entry.problem_solving_rating} />
                        </div>
                        <div>
                          <p className="text-[11px] text-text-secondary">
                            Overall
                          </p>
                          <StarScore score={entry.overall_rating} />
                        </div>
                      </div>

                      {entry.strengths ? (
                        <div>
                          <p className="text-xs font-semibold text-success-700">
                            Strengths
                          </p>
                          <p className="mt-0.5 whitespace-pre-wrap text-sm text-text-body">
                            {entry.strengths}
                          </p>
                        </div>
                      ) : null}

                      {entry.weaknesses ? (
                        <div>
                          <p className="text-xs font-semibold text-warning-800">
                            Areas to improve
                          </p>
                          <p className="mt-0.5 whitespace-pre-wrap text-sm text-text-body">
                            {entry.weaknesses}
                          </p>
                        </div>
                      ) : null}

                      {entry.comments ? (
                        <div>
                          <p className="text-xs font-semibold text-text-secondary">
                            Comments
                          </p>
                          <p className="mt-0.5 whitespace-pre-wrap text-sm text-text-body">
                            {entry.comments}
                          </p>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}
