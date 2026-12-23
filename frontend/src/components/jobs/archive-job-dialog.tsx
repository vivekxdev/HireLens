"use client";

import * as React from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { jobsApi } from "@/lib/api/services";
import type { JobRead } from "@/lib/types/api";

export function ArchiveJobDialog({
  job,
  onClose,
  onArchived,
}: {
  job: Pick<JobRead, "id" | "title">;
  onClose: () => void;
  onArchived: (job: Pick<JobRead, "id" | "title">) => void;
}) {
  const { toast } = useToast();
  const [isArchiving, setIsArchiving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleConfirm() {
    if (isArchiving) return;
    setError(null);
    setIsArchiving(true);
    try {
      await jobsApi.archive(job.id);
      toast({
        variant: "success",
        title: "Job archived",
        description: `${job.title} has been removed from active job listings.`,
      });
      onArchived(job);
    } catch (err) {
      setError(
        getReadableErrorMessage(
          err,
          "Unable to archive this job. Please try again."
        )
      );
      toast({
        variant: "danger",
        title: "Job could not be archived",
        description: "Review the error details and try again.",
      });
    } finally {
      setIsArchiving(false);
    }
  }

  return (
    <ConfirmDialog
      open
      title="Archive job?"
      description={
        <div className="space-y-2">
          <p>
            You are about to archive{" "}
            <strong className="font-semibold text-text-primary">
              {job.title}
            </strong>
            .
          </p>
          <p>
            The job will be removed from active job listings and can no longer
            receive resume uploads. Existing resumes and matching history are
            preserved, but archiving cannot be undone in HireLens.
          </p>
        </div>
      }
      confirmLabel="Archive job"
      cancelLabel="Cancel"
      onCancel={() => {
        if (!isArchiving) onClose();
      }}
      onConfirm={() => void handleConfirm()}
      isLoading={isArchiving}
      error={error}
      variant="danger"
    />
  );
}
