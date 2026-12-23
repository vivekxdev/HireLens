import type { BadgeProps } from "@/components/ui/badge";
import type { InterviewRound, TemplateCategory } from "@/lib/types/api";
import { INTERVIEW_ROUND_OPTIONS } from "@/lib/interviews/labels";

export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  job_description: "Job Description",
  email: "Email",
  interview: "Interview",
};

export const TEMPLATE_CATEGORY_PLURAL_LABELS: Record<TemplateCategory, string> = {
  job_description: "Job Descriptions",
  email: "Email Templates",
  interview: "Interview Templates",
};

export const TEMPLATE_CATEGORY_OPTIONS: Array<{
  value: TemplateCategory;
  label: string;
  description: string;
}> = [
  {
    value: "job_description",
    label: "Job Description",
    description: "Reusable role overview and requirement boilerplate for new jobs.",
  },
  {
    value: "email",
    label: "Email",
    description: "Outreach and scheduling drafts with safe placeholder tokens.",
  },
  {
    value: "interview",
    label: "Interview",
    description: "Structured evaluation guides and interview prep notes.",
  },
];

export const TEMPLATE_CATEGORY_BADGE_VARIANT: Record<
  TemplateCategory,
  NonNullable<BadgeProps["variant"]>
> = {
  job_description: "brand",
  email: "info",
  interview: "success",
};

export const ALLOWED_EMAIL_PLACEHOLDERS: Array<{
  key: string;
  label: string;
  example: string;
}> = [
  { key: "candidate_name", label: "Candidate name", example: "Alex Rivera" },
  { key: "job_title", label: "Job title", example: "Senior Backend Engineer" },
  { key: "interview_date", label: "Interview date", example: "2026-12-30" },
  { key: "interview_time", label: "Interview time", example: "10:00 AM UTC" },
  { key: "recruiter_name", label: "Recruiter name", example: "Jordan Lee" },
  { key: "organization_name", label: "Organization", example: "Acme Recruiting" },
  {
    key: "location_or_link",
    label: "Location or link",
    example: "https://meet.example.com/interview",
  },
];

export const ALLOWED_EMAIL_PLACEHOLDER_KEYS = new Set(
  ALLOWED_EMAIL_PLACEHOLDERS.map((item) => item.key)
);

const VALID_ROUNDS = new Set<string>(
  INTERVIEW_ROUND_OPTIONS.map((option) => option.value)
);

export function extractTemplatePlaceholders(text: string): string[] {
  const regex = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
  const seen: string[] = [];
  let match: RegExpExecArray | null = regex.exec(text);
  while (match !== null) {
    const key = match[1];
    if (!seen.includes(key)) {
      seen.push(key);
    }
    match = regex.exec(text);
  }
  return seen;
}

export function getJobTemplateMetadata(metadata: Record<string, unknown>): {
  department: string;
  requiredSkills: string[];
} {
  const department =
    typeof metadata.department === "string" ? metadata.department.trim() : "";
  const rawSkills = metadata.required_skills;
  const requiredSkills = Array.isArray(rawSkills)
    ? rawSkills
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
  return { department, requiredSkills };
}

export function getInterviewTemplateMetadata(metadata: Record<string, unknown>): {
  interviewRound: InterviewRound | "";
  durationMinutes: number | null;
} {
  const rawRound =
    typeof metadata.interview_round === "string" ? metadata.interview_round : "";
  const interviewRound = VALID_ROUNDS.has(rawRound)
    ? (rawRound as InterviewRound)
    : "";
  const rawDuration = metadata.duration_minutes;
  const durationMinutes =
    typeof rawDuration === "number" &&
    Number.isInteger(rawDuration) &&
    rawDuration >= 15 &&
    rawDuration <= 480
      ? rawDuration
      : null;
  return { interviewRound, durationMinutes };
}
