import type { BadgeVariant } from "@/components/ui/badge";
import type {
  ExtractionStatus,
  ProcessingStatus,
} from "@/lib/types/api";

export const MAX_RESUME_FILE_SIZE_BYTES = 10 * 1024 * 1024;
export const MAX_RESUME_FILES_PER_UPLOAD = 20;
export const RESUME_POLL_INTERVAL_MS = 4000;
export const UPLOAD_BATCH_POLL_INTERVAL_MS = 3000;

export const PROCESSING_STATUS_OPTIONS: Array<{
  value: ProcessingStatus;
  label: string;
}> = [
  { value: "pending", label: "Pending" },
  { value: "processing", label: "Processing" },
  { value: "completed", label: "Completed" },
  { value: "failed", label: "Failed" },
];

export const EXTRACTION_STATUS_OPTIONS: Array<{
  value: ExtractionStatus;
  label: string;
}> = [
  { value: "not_started", label: "Not started" },
  { value: "pending", label: "Pending" },
  { value: "processing", label: "Processing" },
  { value: "completed", label: "Extracted" },
  { value: "failed", label: "Failed" },
];

export const PROCESSING_STATUS_META: Record<
  ProcessingStatus,
  { label: string; variant: BadgeVariant }
> = {
  pending: { label: "Pending", variant: "warning" },
  processing: { label: "Processing", variant: "info" },
  completed: { label: "Completed", variant: "success" },
  failed: { label: "Failed", variant: "danger" },
};

export const EXTRACTION_STATUS_META: Record<
  ExtractionStatus,
  { label: string; variant: BadgeVariant }
> = {
  not_started: { label: "Not started", variant: "neutral" },
  pending: { label: "Pending", variant: "warning" },
  processing: { label: "Processing", variant: "info" },
  completed: { label: "Extracted", variant: "success" },
  failed: { label: "Failed", variant: "danger" },
};

export function isProcessingActive(status: ProcessingStatus): boolean {
  return status === "pending" || status === "processing";
}

export function isExtractionActive(status: ExtractionStatus): boolean {
  return status === "pending" || status === "processing";
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kilobytes = bytes / 1024;
    return `${kilobytes < 10 ? kilobytes.toFixed(1) : kilobytes.toFixed(0)} KB`;
  }
  const megabytes = bytes / (1024 * 1024);
  return `${megabytes.toFixed(1)} MB`;
}

export function validateResumeFiles(files: File[]): string | null {
  if (files.length === 0) {
    return "Select at least one PDF resume to upload.";
  }
  if (files.length > MAX_RESUME_FILES_PER_UPLOAD) {
    return `You can upload up to ${MAX_RESUME_FILES_PER_UPLOAD} PDF files at a time.`;
  }
  if (files.some((file) => !file.name.toLowerCase().endsWith(".pdf"))) {
    return "Only PDF files are allowed.";
  }
  const oversized = files.find(
    (file) => file.size > MAX_RESUME_FILE_SIZE_BYTES
  );
  if (oversized) {
    return `${oversized.name} is larger than the 10 MB file size limit.`;
  }
  const empty = files.find((file) => file.size === 0);
  if (empty) {
    return `${empty.name} is empty and cannot be uploaded.`;
  }
  return null;
}

export function formatUsdCost(value: string | number | null): string {
  if (value == null || value === "") return "—";
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount)) return String(value);
  return `$${amount.toFixed(6)}`;
}

export function formatDurationMs(value: number | null): string {
  if (value == null) return "—";
  if (value < 1000) return `${value} ms`;
  return `${(value / 1000).toFixed(1)} s`;
}
