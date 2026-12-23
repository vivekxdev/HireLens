import type { BadgeVariant } from "@/components/ui/badge";
import type {
  EducationLevel,
  EmploymentType,
  JobStatus,
  MatchStatus,
} from "@/lib/types/api";

export type JobSortField = "created_at" | "updated_at" | "title";
export type SortOrder = "asc" | "desc";

export const JOB_STATUS_OPTIONS: Array<{ value: JobStatus; label: string }> = [
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
];

export const EMPLOYMENT_TYPE_OPTIONS: Array<{
  value: EmploymentType;
  label: string;
}> = [
  { value: "full_time", label: "Full-time" },
  { value: "part_time", label: "Part-time" },
  { value: "contract", label: "Contract" },
  { value: "internship", label: "Internship" },
  { value: "temporary", label: "Temporary" },
];

export const EDUCATION_LEVEL_OPTIONS: Array<{
  value: EducationLevel;
  label: string;
}> = [
  { value: "high_school", label: "High school" },
  { value: "associate", label: "Associate" },
  { value: "bachelor", label: "Bachelor's" },
  { value: "master", label: "Master's" },
  { value: "doctorate", label: "Doctorate" },
];

export const JOB_SORT_OPTIONS: Array<{
  value: JobSortField;
  label: string;
}> = [
  { value: "created_at", label: "Created date" },
  { value: "updated_at", label: "Updated date" },
  { value: "title", label: "Job title" },
];

export const JOB_SORT_ORDER_OPTIONS: Array<{
  value: SortOrder;
  label: string;
}> = [
  { value: "desc", label: "Descending" },
  { value: "asc", label: "Ascending" },
];

const employmentTypeLabels: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  internship: "Internship",
  temporary: "Temporary",
};

const educationLevelLabels: Record<EducationLevel, string> = {
  high_school: "High school",
  associate: "Associate",
  bachelor: "Bachelor's",
  master: "Master's",
  doctorate: "Doctorate",
};

export function formatEmploymentType(
  value: EmploymentType | null | undefined
): string {
  if (!value) return "Not specified";
  return employmentTypeLabels[value] ?? value;
}

export function formatEducationLevel(
  value: EducationLevel | null | undefined
): string {
  if (!value) return "Not specified";
  return educationLevelLabels[value] ?? value;
}

export function formatExperienceRange(
  min: number | null | undefined,
  max: number | null | undefined
): string {
  if (min == null && max == null) return "Not specified";
  if (min != null && max != null) return `${min}–${max} years`;
  if (min != null) return `${min}+ years`;
  return `Up to ${max} years`;
}

export function getJobStatusMeta(status: JobStatus): {
  label: string;
  variant: BadgeVariant;
} {
  return status === "open"
    ? { label: "Open", variant: "success" }
    : { label: "Closed", variant: "neutral" };
}

export const MATCH_STATUS_META: Record<
  MatchStatus,
  { label: string; variant: BadgeVariant }
> = {
  matched: { label: "Matched", variant: "success" },
  insufficient_job_requirements: {
    label: "Insufficient job requirements",
    variant: "warning",
  },
  no_extraction: { label: "No extraction", variant: "neutral" },
  extraction_pending: { label: "Extraction pending", variant: "warning" },
  extraction_processing: { label: "Extraction processing", variant: "info" },
  extraction_failed: { label: "Extraction failed", variant: "danger" },
  extraction_invalid: { label: "Extraction invalid", variant: "danger" },
};
