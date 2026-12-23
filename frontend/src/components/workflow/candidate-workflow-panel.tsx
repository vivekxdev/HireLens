"use client";

import * as React from "react";
import {
  BookmarkMinus,
  BookmarkPlus,
  Info,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Label,
  Select,
  useToast,
} from "@/components/ui";
import { ApplicationStatusBadge } from "@/components/workflow/application-status-badge";
import { WorkflowActionDialog } from "@/components/workflow/workflow-action-dialog";
import { WorkflowHistoryTimeline } from "@/components/workflow/workflow-history-timeline";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { workflowApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import {
  APPLICATION_STATUS_META,
  DECISION_META,
  DECISION_TARGET_STATUS,
  deriveCurrentStatusFromHistory,
  getAllowedNextStatuses,
  getAvailableDecisions,
  isTerminalStatus,
} from "@/lib/workflow/labels";
import type {
  ApplicationStatus,
  CandidateApplicationHistoryRead,
  DecisionAction,
} from "@/lib/types/api";

type PendingAction =
  | { kind: "decision"; decision: DecisionAction }
  | { kind: "status"; targetStatus: ApplicationStatus }
  | { kind: "remove_shortlist" }
  | null;

export function CandidateWorkflowPanel({
  jobId,
  jobTitle,
  candidateId,
  candidateName,
  archived = false,
  onWorkflowChanged,
  compact = false,
}: {
  jobId: string;
  jobTitle?: string;
  candidateId: string;
  candidateName: string;
  archived?: boolean;
  onWorkflowChanged?: () => void;
  compact?: boolean;
}) {
  const { user } = useAuth();
  const { toast } = useToast();

  const [history, setHistory] = React.useState<
    CandidateApplicationHistoryRead[]
  >([]);
  const [authoritativeStatus, setAuthoritativeStatus] =
    React.useState<ApplicationStatus | null>(null);
  const [isLoading, setIsLoading] = React.useState(!archived);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = React.useState<string | null>(null);
  const [pendingAction, setPendingAction] = React.useState<PendingAction>(null);
  const [dialogError, setDialogError] = React.useState<string | null>(null);
  const [isMutating, setIsMutating] = React.useState(false);
  const [selectedNextStatus, setSelectedNextStatus] = React.useState<
    "" | ApplicationStatus
  >("");
  const [refreshKey, setRefreshKey] = React.useState(0);
  const mutatingRef = React.useRef(false);

  const loadHistory = React.useCallback(
    async (signal?: AbortSignal) => {
      if (archived || !jobId || !candidateId) {
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setLoadError(null);
      try {
        const response = await workflowApi.getHistory(
          jobId,
          candidateId,
          signal
        );
        if (signal?.aborted) return;
        setHistory(response.items);
        setAuthoritativeStatus(deriveCurrentStatusFromHistory(response.items));
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        setLoadError(
          getReadableErrorMessage(
            err,
            "Unable to load recruiter workflow history for this job."
          )
        );
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [archived, jobId, candidateId]
  );

  React.useEffect(() => {
    setAuthoritativeStatus(null);
    setHistory([]);
    setActionError(null);
    setActionSuccess(null);
    setSelectedNextStatus("");
    setPendingAction(null);
    setDialogError(null);
    const controller = new AbortController();
    void loadHistory(controller.signal);
    return () => controller.abort();
  }, [loadHistory, refreshKey]);

  const currentStatus: ApplicationStatus =
    authoritativeStatus ?? deriveCurrentStatusFromHistory(history);
  const allowedNextStatuses = getAllowedNextStatuses(currentStatus);
  const availableDecisions = getAvailableDecisions(currentStatus);
  const canShortlist = allowedNextStatuses.includes("shortlisted");
  const isShortlisted = currentStatus === "shortlisted";
  const terminal = isTerminalStatus(currentStatus);

  async function runShortlistAdd() {
    if (mutatingRef.current || archived) return;
    mutatingRef.current = true;
    setIsMutating(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      const application = await workflowApi.addToShortlist(jobId, candidateId);
      setAuthoritativeStatus(application.status);
      const message = `${candidateName} is now shortlisted${
        jobTitle ? ` for ${jobTitle}` : ""
      }.`;
      setActionSuccess(message);
      toast({
        title: "Candidate shortlisted",
        description: message,
        variant: "success",
      });
      await loadHistory();
      onWorkflowChanged?.();
    } catch (err) {
      const message = getReadableErrorMessage(
        err,
        "Unable to shortlist this candidate."
      );
      setActionError(message);
    } finally {
      mutatingRef.current = false;
      setIsMutating(false);
    }
  }

  async function runShortlistRemove() {
    if (mutatingRef.current || archived) return;
    mutatingRef.current = true;
    setIsMutating(true);
    setDialogError(null);
    setActionError(null);
    setActionSuccess(null);
    try {
      await workflowApi.removeFromShortlist(jobId, candidateId);
      setAuthoritativeStatus("new");
      setPendingAction(null);
      const message = `${candidateName} was removed from the shortlist.`;
      setActionSuccess(message);
      toast({
        title: "Removed from shortlist",
        description: message,
        variant: "info",
      });
      await loadHistory();
      onWorkflowChanged?.();
    } catch (err) {
      setDialogError(
        getReadableErrorMessage(
          err,
          "Unable to remove this candidate from the shortlist."
        )
      );
    } finally {
      mutatingRef.current = false;
      setIsMutating(false);
    }
  }

  async function runDecision(decision: DecisionAction, reason: string | null) {
    if (mutatingRef.current || archived) return;
    mutatingRef.current = true;
    setIsMutating(true);
    setDialogError(null);
    setActionError(null);
    setActionSuccess(null);
    try {
      const result = await workflowApi.recordDecision(jobId, candidateId, {
        decision,
        reason,
      });
      setAuthoritativeStatus(result.application.status);
      setPendingAction(null);
      const label = APPLICATION_STATUS_META[result.application.status].label;
      const message = result.history
        ? `Status updated to ${label}. Decision recorded in history.`
        : `Candidate is already in ${label} status; no duplicate history entry was created.`;
      setActionSuccess(message);
      toast({
        title: result.history ? "Decision recorded" : "No status change",
        description: message,
        variant: result.history ? "success" : "info",
      });
      await loadHistory();
      onWorkflowChanged?.();
    } catch (err) {
      setDialogError(
        getReadableErrorMessage(err, "Unable to record hiring decision.")
      );
    } finally {
      mutatingRef.current = false;
      setIsMutating(false);
    }
  }

  async function runStatusUpdate(
    targetStatus: ApplicationStatus,
    reason: string | null
  ) {
    if (mutatingRef.current || archived) return;
    mutatingRef.current = true;
    setIsMutating(true);
    setDialogError(null);
    setActionError(null);
    setActionSuccess(null);
    try {
      const application = await workflowApi.updateStatus(jobId, candidateId, {
        status: targetStatus,
        reason,
      });
      const nextStatus = application?.status ?? "new";
      setAuthoritativeStatus(nextStatus);
      setSelectedNextStatus("");
      setPendingAction(null);
      const label = APPLICATION_STATUS_META[nextStatus].label;
      const message = `Application status updated to ${label}.`;
      setActionSuccess(message);
      toast({
        title: "Status updated",
        description: message,
        variant: "success",
      });
      await loadHistory();
      onWorkflowChanged?.();
    } catch (err) {
      setDialogError(
        getReadableErrorMessage(err, "Unable to update candidate status.")
      );
    } finally {
      mutatingRef.current = false;
      setIsMutating(false);
    }
  }

  function closePendingDialog() {
    if (isMutating) return;
    setPendingAction(null);
    setDialogError(null);
  }

  if (archived) {
    return (
      <Alert variant="warning" title="Workflow unavailable for archived job">
        <p className="text-xs">
          {jobTitle ? `${jobTitle} is archived.` : "This job is archived."}{" "}
          Recruiter workflow actions and transition history are only available
          for active jobs.
        </p>
      </Alert>
    );
  }

  const dialogDecisionMeta =
    pendingAction?.kind === "decision"
      ? DECISION_META[pendingAction.decision]
      : null;

  return (
    <div className={compact ? "space-y-4" : "space-y-5"}>
      {/* Current status & controls header */}
      <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border-subtle bg-surface-subtle/80 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-text-secondary">
              Current stage:
            </span>
            {isLoading && authoritativeStatus === null ? (
              <Badge variant="neutral">Loading...</Badge>
            ) : (
              <ApplicationStatusBadge status={currentStatus} />
            )}
            {terminal ? (
              <Badge variant="neutral">Final status</Badge>
            ) : null}
          </div>
          <p className="text-xs text-text-secondary">
            {jobTitle
              ? `Pipeline stage for ${jobTitle}.`
              : APPLICATION_STATUS_META[currentStatus].description}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => setRefreshKey((key) => key + 1)}
          disabled={isLoading || isMutating}
          leftIcon={
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          }
        >
          Refresh workflow
        </Button>
      </div>

      {/* Explicit human-decision reminder */}
      <p className="flex items-start gap-1.5 text-xs text-text-secondary">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
        <span>
          Every shortlist, status update, and hiring decision requires an
          explicit recruiter action and is recorded in the immutable history.
        </span>
      </p>

      {actionSuccess ? (
        <Alert
          variant="success"
          onDismiss={() => setActionSuccess(null)}
        >
          {actionSuccess}
        </Alert>
      ) : null}

      {actionError ? (
        <Alert variant="danger" onDismiss={() => setActionError(null)}>
          {actionError}
        </Alert>
      ) : null}

      {/* Actions area */}
      {!isLoading && !loadError ? (
        terminal ? (
          <div className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-border-subtle bg-surface px-4 py-3 text-xs text-text-body">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-text-muted"
              aria-hidden="true"
            />
            <p>
              This candidate is in a final stage (
              <strong className="text-text-primary">
                {APPLICATION_STATUS_META[currentStatus].label}
              </strong>
              ). No further workflow transitions are permitted by the backend.
            </p>
          </div>
        ) : (
          <div className="space-y-4 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-4 shadow-[var(--shadow-xs)]">
            <div className="flex flex-wrap items-center gap-2">
              {canShortlist ? (
                <Button
                  size="sm"
                  onClick={() => void runShortlistAdd()}
                  isLoading={isMutating && pendingAction === null}
                  disabled={isMutating}
                  leftIcon={
                    <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                >
                  Shortlist candidate
                </Button>
              ) : null}

              {isShortlisted ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => {
                    setDialogError(null);
                    setPendingAction({ kind: "remove_shortlist" });
                  }}
                  leftIcon={
                    <BookmarkMinus className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                >
                  Remove from shortlist
                </Button>
              ) : null}

              {availableDecisions.map((decision) => {
                const meta = DECISION_META[decision];
                return (
                  <Button
                    key={decision}
                    size="sm"
                    variant={meta.variant}
                    disabled={isMutating}
                    onClick={() => {
                      setDialogError(null);
                      setPendingAction({ kind: "decision", decision });
                    }}
                  >
                    {meta.label}
                  </Button>
                );
              })}
            </div>

            {allowedNextStatuses.length > 0 ? (
              <div className="flex flex-col gap-2 border-t border-border-subtle/70 pt-3 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1 sm:max-w-xs">
                  <Label
                    htmlFor={`workflow-status-select-${jobId}-${candidateId}`}
                    className="text-xs"
                  >
                    Or update status directly
                  </Label>
                  <Select
                    id={`workflow-status-select-${jobId}-${candidateId}`}
                    value={selectedNextStatus}
                    disabled={isMutating}
                    onChange={(event) =>
                      setSelectedNextStatus(
                        event.target.value as "" | ApplicationStatus
                      )
                    }
                    className="h-9 text-xs"
                  >
                    <option value="">Select next status...</option>
                    {allowedNextStatuses.map((statusOption) => (
                      <option key={statusOption} value={statusOption}>
                        {APPLICATION_STATUS_META[statusOption].label}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-9"
                  disabled={!selectedNextStatus || isMutating}
                  onClick={() => {
                    if (!selectedNextStatus) return;
                    setDialogError(null);
                    setPendingAction({
                      kind: "status",
                      targetStatus: selectedNextStatus,
                    });
                  }}
                >
                  Update status
                </Button>
              </div>
            ) : null}
          </div>
        )
      ) : null}

      {/* Immutable history timeline */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-[0.04em] text-text-secondary">
            Transition history ({history.length})
          </h4>
          <span className="text-[11px] text-text-muted">
            Ordered oldest first
          </span>
        </div>
        <WorkflowHistoryTimeline
          items={history}
          currentUserId={user?.id}
          isLoading={isLoading}
          error={loadError}
          onRetry={() => setRefreshKey((key) => key + 1)}
        />
      </div>

      {/* Confirmation dialog for removing from shortlist */}
      <ConfirmDialog
        open={pendingAction?.kind === "remove_shortlist"}
        title="Remove from shortlist"
        description={
          <span>
            Remove <strong>{candidateName}</strong> from the shortlist
            {jobTitle ? ` for ${jobTitle}` : ""}? Their stage will return to{" "}
            <strong>New</strong> and this change will be recorded in history.
          </span>
        }
        confirmLabel="Remove from shortlist"
        onCancel={closePendingDialog}
        onConfirm={() => void runShortlistRemove()}
        isLoading={isMutating}
        error={dialogError}
      />

      {/* Action dialog with optional reason for explicit decisions */}
      {pendingAction?.kind === "decision" && dialogDecisionMeta ? (
        <WorkflowActionDialog
          open
          title={dialogDecisionMeta.label}
          description={dialogDecisionMeta.description}
          confirmLabel={dialogDecisionMeta.confirmLabel}
          confirmVariant={
            dialogDecisionMeta.variant === "danger" ? "danger" : "primary"
          }
          candidateName={candidateName}
          currentStatus={currentStatus}
          targetStatus={DECISION_TARGET_STATUS[pendingAction.decision]}
          isSubmitting={isMutating}
          error={dialogError}
          onCancel={closePendingDialog}
          onConfirm={(reason) => void runDecision(pendingAction.decision, reason)}
        />
      ) : null}

      {/* Action dialog with optional reason for direct status updates */}
      {pendingAction?.kind === "status" ? (
        <WorkflowActionDialog
          open
          title={`Update status to ${APPLICATION_STATUS_META[pendingAction.targetStatus].label}`}
          description={
            APPLICATION_STATUS_META[pendingAction.targetStatus].description
          }
          confirmLabel="Save status"
          confirmVariant={
            pendingAction.targetStatus === "rejected" ? "danger" : "primary"
          }
          candidateName={candidateName}
          currentStatus={currentStatus}
          targetStatus={pendingAction.targetStatus}
          isSubmitting={isMutating}
          error={dialogError}
          onCancel={closePendingDialog}
          onConfirm={(reason) =>
            void runStatusUpdate(pendingAction.targetStatus, reason)
          }
        />
      ) : null}
    </div>
  );
}
