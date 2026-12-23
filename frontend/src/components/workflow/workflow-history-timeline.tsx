import { ArrowRight, Clock, History, MessageSquareText, User } from "lucide-react";
import { Alert, Button, Skeleton } from "@/components/ui";
import { ApplicationStatusBadge } from "@/components/workflow/application-status-badge";
import {
  formatRecruiterActor,
  HISTORY_ACTION_LABELS,
} from "@/lib/workflow/labels";
import type { CandidateApplicationHistoryRead } from "@/lib/types/api";
import { formatDateTime } from "@/lib/utils";

export function WorkflowHistoryTimeline({
  items,
  currentUserId,
  isLoading = false,
  error = null,
  onRetry,
}: {
  items: CandidateApplicationHistoryRead[];
  currentUserId?: string | null;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  if (isLoading) {
    return (
      <div aria-busy="true" className="space-y-3">
        <span role="status" className="sr-only">
          Loading workflow history...
        </span>
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
      </div>
    );
  }

  if (error) {
    return (
      <Alert variant="danger" title="Could not load workflow history">
        <p>{error}</p>
        {onRetry ? (
          <Button
            variant="outline"
            size="sm"
            className="mt-2 bg-surface"
            onClick={onRetry}
          >
            Try again
          </Button>
        ) : null}
      </Alert>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex items-start gap-3 rounded-[var(--radius-control)] border border-dashed border-border-strong bg-surface-subtle/70 px-4 py-4">
        <History className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
        <div>
          <p className="text-sm font-medium text-text-body">
            No workflow actions recorded yet
          </p>
          <p className="mt-0.5 text-xs text-text-secondary">
            Shortlist changes, status updates, and explicit recruiter decisions
            will appear here as an immutable timeline.
          </p>
        </div>
      </div>
    );
  }

  return (
    <ol
      aria-label="Workflow transition history"
      className="relative space-y-4 border-l border-border-subtle pl-5"
    >
      {items.map((entry) => {
        const actorLabel = formatRecruiterActor(
          entry.recruiter_user_id,
          currentUserId
        );
        return (
          <li key={entry.id} className="relative">
            <span
              className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-brand-600 ring-1 ring-border-subtle"
              aria-hidden="true"
            />
            <div className="space-y-2 rounded-[var(--radius-control)] border border-border-subtle bg-surface p-3.5 shadow-[var(--shadow-xs)]">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-semibold text-text-primary">
                  {HISTORY_ACTION_LABELS[entry.action]}
                </p>
                <span className="inline-flex items-center gap-1 text-[11px] text-text-secondary tabular-nums">
                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {formatDateTime(entry.created_at)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <ApplicationStatusBadge status={entry.previous_status} />
                <ArrowRight
                  className="h-3.5 w-3.5 text-text-muted"
                  aria-label="to"
                />
                <ApplicationStatusBadge status={entry.new_status} />
              </div>

              {entry.reason ? (
                <div className="flex items-start gap-2 rounded-md bg-surface-subtle px-3 py-2 text-xs text-text-body">
                  <MessageSquareText
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-muted"
                    aria-hidden="true"
                  />
                  <p className="break-words whitespace-pre-wrap leading-relaxed">
                    {entry.reason}
                  </p>
                </div>
              ) : null}

              <p
                className="flex items-center gap-1.5 text-[11px] text-text-secondary"
                title={`Actor user ID: ${entry.recruiter_user_id}`}
              >
                <User className="h-3 w-3 shrink-0 text-text-muted" aria-hidden="true" />
                <span>{actorLabel}</span>
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
