"use client";

import * as React from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import {
  Alert,
  Button,
  Dialog,
  FormField,
  Textarea,
} from "@/components/ui";
import { ApplicationStatusBadge } from "@/components/workflow/application-status-badge";
import {
  APPLICATION_STATUS_META,
  isTerminalStatus,
  MAX_WORKFLOW_REASON_LENGTH,
} from "@/lib/workflow/labels";
import type { ApplicationStatus } from "@/lib/types/api";

export interface WorkflowActionDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  confirmVariant?: "primary" | "danger";
  candidateName: string;
  currentStatus: ApplicationStatus;
  targetStatus: ApplicationStatus;
  isSubmitting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (reason: string | null) => void;
}

export function WorkflowActionDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmVariant = "primary",
  candidateName,
  currentStatus,
  targetStatus,
  isSubmitting,
  error,
  onCancel,
  onConfirm,
}: WorkflowActionDialogProps) {
  const [reason, setReason] = React.useState("");
  const [validationError, setValidationError] = React.useState<string | null>(
    null
  );
  const submittingRef = React.useRef(false);

  React.useEffect(() => {
    if (open) {
      setReason("");
      setValidationError(null);
      submittingRef.current = false;
    }
  }, [open, title, targetStatus]);

  React.useEffect(() => {
    submittingRef.current = isSubmitting;
  }, [isSubmitting]);

  const terminal = isTerminalStatus(targetStatus);
  const remaining = MAX_WORKFLOW_REASON_LENGTH - reason.length;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;

    if (reason.length > MAX_WORKFLOW_REASON_LENGTH) {
      setValidationError(
        `Reason must be ${MAX_WORKFLOW_REASON_LENGTH} characters or fewer.`
      );
      return;
    }

    setValidationError(null);
    submittingRef.current = true;
    const trimmed = reason.trim();
    onConfirm(trimmed.length > 0 ? trimmed : null);
  }

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      disableClose={isSubmitting}
      size="md"
      title={title}
      description={`${candidateName} — ${description}`}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="workflow-action-form"
            variant={confirmVariant}
            isLoading={isSubmitting}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form
        id="workflow-action-form"
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle px-3.5 py-2.5 text-xs">
          <span className="font-medium text-text-secondary">Transition:</span>
          <ApplicationStatusBadge status={currentStatus} />
          <ArrowRight className="h-3.5 w-3.5 text-text-muted" aria-label="to" />
          <ApplicationStatusBadge status={targetStatus} />
        </div>

        {terminal ? (
          <Alert variant="warning" title="Final workflow decision">
            <p className="flex items-start gap-1.5 text-xs">
              <AlertTriangle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>
                <strong>{APPLICATION_STATUS_META[targetStatus].label}</strong>{" "}
                is a terminal status. The backend does not allow further status
                transitions once this action is saved.
              </span>
            </p>
          </Alert>
        ) : null}

        {error ? (
          <Alert variant="danger" title="Action failed">
            {error}
          </Alert>
        ) : null}

        <FormField
          label="Decision note / reason (optional)"
          htmlFor="workflow-reason"
          hint={`${remaining} characters remaining. Saved to the candidate's hiring history.`}
          error={validationError}
        >
          <Textarea
            id="workflow-reason"
            name="reason"
            value={reason}
            maxLength={MAX_WORKFLOW_REASON_LENGTH}
            onChange={(event) => {
              setReason(event.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder="Add context for your team (optional)..."
            rows={4}
            disabled={isSubmitting}
            hasError={Boolean(validationError)}
          />
        </FormField>
      </form>
    </Dialog>
  );
}
