"use client";

import * as React from "react";
import {
  FileText,
  RefreshCw,
  Upload,
  UploadCloud,
  X,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  FormField,
  Select,
} from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { resumesApi } from "@/lib/api/services";
import {
  formatFileSize,
  MAX_RESUME_FILES_PER_UPLOAD,
  MAX_RESUME_FILE_SIZE_BYTES,
  UPLOAD_BATCH_POLL_INTERVAL_MS,
  validateResumeFiles,
} from "@/lib/resumes/labels";
import type { JobRead, ResumeUploadResponse } from "@/lib/types/api";
import { cn } from "@/lib/utils";

export interface ResumeUploadJobOption {
  id: string;
  title: string;
}

export interface UploadResumesDialogProps {
  job?: Pick<JobRead, "id" | "title">;
  jobs?: ResumeUploadJobOption[];
  onClose: () => void;
  onUploaded?: (response: ResumeUploadResponse) => void;
}

export function UploadResumesDialog({
  job,
  jobs,
  onClose,
  onUploaded,
}: UploadResumesDialogProps) {
  const { toast } = useToast();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [selectedJobId, setSelectedJobId] = React.useState(job?.id ?? "");
  const [files, setFiles] = React.useState<File[]>([]);
  const [isDragging, setIsDragging] = React.useState(false);
  const [isUploading, setIsUploading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<ResumeUploadResponse | null>(
    null
  );
  const [batch, setBatch] = React.useState<ResumeUploadResponse["batch"] | null>(
    null
  );
  const [batchError, setBatchError] = React.useState<string | null>(null);
  const [isBatchRefreshing, setIsBatchRefreshing] = React.useState(false);
  const [pollingPaused, setPollingPaused] = React.useState(false);

  const selectId = `upload-resumes-job-${job?.id ?? "picker"}`;
  const inputId = `upload-resumes-files-${job?.id ?? "picker"}`;

  const availableJobs = React.useMemo<ResumeUploadJobOption[]>(() => {
    if (job) return [{ id: job.id, title: job.title }];
    return jobs ?? [];
  }, [job, jobs]);

  const selectedJob = React.useMemo<ResumeUploadJobOption | null>(() => {
    if (job) return { id: job.id, title: job.title };
    return (
      availableJobs.find((option) => option.id === selectedJobId) ?? null
    );
  }, [availableJobs, job, selectedJobId]);

  function applySelectedFiles(nextFiles: File[]) {
    if (nextFiles.length === 0) return;
    setFiles(nextFiles);
    setError(validateResumeFiles(nextFiles));
  }

  function handleInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const nextFiles = Array.from(event.target.files ?? []);
    event.target.value = "";
    applySelectedFiles(nextFiles);
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (isUploading) return;
    applySelectedFiles(Array.from(event.dataTransfer.files ?? []));
  }

  function handleRemoveFile(index: number) {
    setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setError(null);
  }

  const currentBatch = batch ?? result?.batch ?? null;
  const acceptedCount = currentBatch?.accepted_files ?? 0;
  const processedCount =
    (currentBatch?.completed_files ?? 0) +
    (currentBatch?.failed_files ?? 0);
  const batchFinished =
    !result || acceptedCount === 0 || processedCount >= acceptedCount;
  const progressFraction =
    acceptedCount === 0
      ? 0
      : Math.min(1, processedCount / Math.max(1, acceptedCount));
  const progressPercent = Math.round(progressFraction * 100);

  React.useEffect(() => {
    if (!result || batchFinished || pollingPaused) return;

    const batchId = result.batch.id;
    const controller = new AbortController();
    let cancelled = false;
    let timer: number | undefined;

    const poll = async () => {
      if (cancelled) return;
      setIsBatchRefreshing(true);
      try {
        const updated = await resumesApi.getUploadBatch(
          batchId,
          controller.signal
        );
        if (cancelled) return;
        setBatch(updated);
        setBatchError(null);
        const processed =
          updated.completed_files + updated.failed_files;
        if (updated.accepted_files > 0 && processed < updated.accepted_files) {
          timer = window.setTimeout(poll, UPLOAD_BATCH_POLL_INTERVAL_MS);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setBatchError(
          getReadableErrorMessage(
            err,
            "Unable to refresh upload batch progress."
          )
        );
        setPollingPaused(true);
      } finally {
        if (!cancelled) setIsBatchRefreshing(false);
      }
    };

    timer = window.setTimeout(poll, UPLOAD_BATCH_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [batchFinished, pollingPaused, result]);

  async function handleRetryBatchProgress() {
    if (!result || isBatchRefreshing) return;
    setIsBatchRefreshing(true);
    setBatchError(null);
    try {
      const updated = await resumesApi.getUploadBatch(result.batch.id);
      setBatch(updated);
      setPollingPaused(false);
    } catch (err) {
      setBatchError(
        getReadableErrorMessage(
          err,
          "Unable to refresh upload batch progress."
        )
      );
      setPollingPaused(true);
    } finally {
      setIsBatchRefreshing(false);
    }
  }

  async function handleUpload() {
    if (isUploading) return;
    setError(null);

    if (!selectedJob) {
      setError(
        availableJobs.length === 0
          ? "No active jobs are available. Create or reopen a job before uploading resumes."
          : "Select a job before uploading."
      );
      return;
    }

    const validationError = validateResumeFiles(files);
    if (validationError) {
      setError(validationError);
      return;
    }

    setIsUploading(true);
    try {
      const response = await resumesApi.upload(selectedJob.id, files);
      setResult(response);
      setBatch(response.batch);
      setBatchError(null);
      setPollingPaused(false);
      setFiles([]);
      if (inputRef.current) inputRef.current.value = "";

      const { accepted_files: accepted, rejected_files: rejected } =
        response.batch;
      if (accepted > 0) {
        toast({
          variant: rejected > 0 ? "warning" : "success",
          title: `${accepted} ${accepted === 1 ? "resume" : "resumes"} uploaded`,
          description:
            rejected > 0
              ? `${rejected} ${rejected === 1 ? "file was" : "files were"} rejected. Review the details below.`
              : `Processing has started for ${selectedJob.title}.`,
        });
      } else {
        toast({
          variant: "danger",
          title: "No resumes were accepted",
          description: "Review the rejection reasons below and try again.",
        });
      }
      onUploaded?.(response);
    } catch (err) {
      setError(
        getReadableErrorMessage(
          err,
          "Unable to upload resumes. Please try again."
        )
      );
      toast({
        variant: "danger",
        title: "Resume upload failed",
        description: "Review the error details and try again.",
      });
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <Dialog
      open
      onClose={() => {
        if (!isUploading) onClose();
      }}
      disableClose={isUploading}
      title="Upload resumes"
      description={
        selectedJob
          ? `Upload PDF resumes for ${selectedJob.title}. Files are processed per job and duplicate uploads are rejected.`
          : "Choose a job, then upload PDF resumes. Files are processed per job and duplicate uploads are rejected."
      }
      size="md"
      footer={
        result ? (
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isUploading}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleUpload()}
              isLoading={isUploading}
              leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
            >
              {isUploading ? "Uploading..." : "Upload PDFs"}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4">
        {error ? (
          <Alert variant="danger" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        ) : null}

        {result && currentBatch ? (
          <div className="space-y-3">
            <Alert
              variant={
                result.batch.rejected_files > 0 ? "warning" : "success"
              }
              title={`Upload complete: ${result.batch.accepted_files} accepted, ${result.batch.rejected_files} rejected`}
            >
              Review the per-file results below.
            </Alert>

            {currentBatch.accepted_files > 0 ? (
              <div className="space-y-2 rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle px-3.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.04em] text-text-secondary">
                    Batch processing
                  </p>
                  <p className="text-xs text-text-secondary tabular-nums">
                    {Math.min(processedCount, currentBatch.accepted_files)} of{" "}
                    {currentBatch.accepted_files} accepted files processed
                  </p>
                </div>
                <div
                  role="progressbar"
                  aria-label="Batch processing progress"
                  aria-valuemin={0}
                  aria-valuemax={currentBatch.accepted_files}
                  aria-valuenow={Math.min(
                    processedCount,
                    currentBatch.accepted_files
                  )}
                  className="h-2 overflow-hidden rounded-full bg-surface-muted"
                >
                  <div
                    className="h-full rounded-full bg-brand-600 transition-[width] duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-secondary">
                  <p>
                    {currentBatch.completed_files} completed ·{" "}
                    {currentBatch.failed_files} failed
                  </p>
                  <p>
                    {batchFinished
                      ? currentBatch.failed_files > 0
                        ? "Batch finished with failures."
                        : "Batch processing finished."
                      : isBatchRefreshing
                        ? "Checking batch status..."
                        : "Status updates automatically."}
                  </p>
                </div>
                {batchError ? (
                  <Alert variant="warning" title="Batch progress unavailable">
                    <p>{batchError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-2 bg-surface"
                      onClick={() => void handleRetryBatchProgress()}
                      disabled={isBatchRefreshing}
                      leftIcon={
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${isBatchRefreshing ? "animate-spin" : ""}`}
                          aria-hidden="true"
                        />
                      }
                    >
                      Retry batch status
                    </Button>
                  </Alert>
                ) : null}
              </div>
            ) : null}

            <ul className="max-h-56 space-y-2 overflow-y-auto">
              {result.results.map((item, index) => {
                const isDuplicate = Boolean(
                  item.reason && /duplicate/i.test(item.reason)
                );
                return (
                  <li
                    key={`${item.filename}-${index}`}
                    className="flex items-start justify-between gap-3 rounded-[var(--radius-control)] border border-border-subtle bg-surface px-3 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-text-primary">
                        {item.filename}
                      </p>
                      {item.reason ? (
                        <p className="mt-0.5 text-xs text-danger-600">
                          {item.reason}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                      {isDuplicate ? (
                        <Badge variant="warning">Duplicate</Badge>
                      ) : null}
                      <Badge
                        variant={
                          item.status === "accepted" ? "success" : "danger"
                        }
                      >
                        {item.status === "accepted" ? "Accepted" : "Rejected"}
                      </Badge>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {!result ? (
          <>
            {!job ? (
              availableJobs.length > 0 ? (
                <FormField
                  label="Job"
                  htmlFor={selectId}
                  required
                  hint="Choose the active job that should receive these resumes."
                >
                  <Select
                    id={selectId}
                    name="job_id"
                    value={selectedJobId}
                    onChange={(event) => {
                      setSelectedJobId(event.target.value);
                      setError(null);
                    }}
                    disabled={isUploading}
                  >
                    <option value="">Select a job...</option>
                    {availableJobs.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.title}
                      </option>
                    ))}
                  </Select>
                </FormField>
              ) : (
                <Alert variant="warning" title="No active jobs available">
                  Create or reopen a job before uploading resumes.
                </Alert>
              )
            ) : null}

            {isUploading ? (
              <div className="space-y-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-3">
                <p role="status" className="text-sm font-medium text-brand-800">
                  Uploading {files.length}{" "}
                  {files.length === 1 ? "file" : "files"}...
                </p>
                <div
                  role="progressbar"
                  aria-label="Upload progress"
                  className="h-2 overflow-hidden rounded-full bg-brand-100"
                >
                  <div className="h-full w-1/2 animate-pulse rounded-full bg-brand-600" />
                </div>
              </div>
            ) : null}

            <FormField
              label="Resume PDF files"
              htmlFor={inputId}
              required
              hint={`Drop or choose up to ${MAX_RESUME_FILES_PER_UPLOAD} PDF files, ${formatFileSize(MAX_RESUME_FILE_SIZE_BYTES)} each.`}
            >
              <div
                role="group"
                aria-label="PDF drop zone"
                onDragEnter={(event) => {
                  event.preventDefault();
                  if (!isUploading) setIsDragging(true);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                }}
                onDragLeave={(event) => {
                  if (
                    !event.currentTarget.contains(
                      event.relatedTarget as Node | null
                    )
                  ) {
                    setIsDragging(false);
                  }
                }}
                onDrop={handleDrop}
                className={cn(
                  "flex flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] border-2 border-dashed px-4 py-6 text-center transition-colors duration-[var(--hl-duration-fast)]",
                  isDragging
                    ? "border-brand-500 bg-brand-50"
                    : "border-border-strong bg-surface-subtle/70",
                  isUploading && "opacity-60"
                )}
              >
                <input
                  ref={inputRef}
                  id={inputId}
                  name="files"
                  type="file"
                  multiple
                  accept=".pdf,application/pdf"
                  onChange={handleInputChange}
                  disabled={isUploading}
                  className="sr-only"
                />
                <UploadCloud
                  className="h-7 w-7 text-brand-600"
                  aria-hidden="true"
                />
                <div>
                  <p className="text-sm font-medium text-text-primary">
                    Drag and drop PDF resumes here
                  </p>
                  <p className="mt-0.5 text-xs text-text-secondary">
                    PDF only. Duplicate files are rejected per job.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => inputRef.current?.click()}
                  disabled={isUploading}
                  leftIcon={
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                >
                  Choose files
                </Button>
              </div>
            </FormField>

            {files.length > 0 ? (
              <div className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.04em] text-text-secondary">
                    Selected files
                  </p>
                  <p className="text-xs text-text-secondary tabular-nums">
                    {files.length}{" "}
                    {files.length === 1 ? "file" : "files"} ·{" "}
                    {formatFileSize(
                      files.reduce((total, file) => total + file.size, 0)
                    )}
                  </p>
                </div>
                <ul className="mt-2 space-y-1.5">
                  {files.map((file, index) => (
                    <li
                      key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
                      className="flex items-center justify-between gap-2 rounded-md bg-surface px-2.5 py-1.5 text-xs text-text-body ring-1 ring-border-subtle"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText
                          className="h-3.5 w-3.5 shrink-0 text-text-muted"
                          aria-hidden="true"
                        />
                        <span className="truncate font-medium text-text-primary">
                          {file.name}
                        </span>
                        <span className="shrink-0 text-text-muted tabular-nums">
                          {formatFileSize(file.size)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveFile(index)}
                        disabled={isUploading}
                        aria-label={`Remove ${file.name}`}
                        className="cursor-pointer rounded-md p-1 text-text-muted transition-colors duration-[var(--hl-duration-fast)] hover:bg-danger-50 hover:text-danger-600 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-danger)] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
