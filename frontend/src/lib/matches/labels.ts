import { MATCH_STATUS_META } from "@/lib/jobs/labels";
import type {
  CandidateMatchRead,
  EducationSignal,
  EvidenceSource,
  EvidenceType,
  ExperienceSignal,
  MatchStatus,
  MatchWeights,
  SignalScore,
} from "@/lib/types/api";

export type MatchSignalKey = keyof MatchWeights;
export type MatchSortField = "score" | "created_at";
export type MatchSortOrder = "asc" | "desc";
export type MatchStatusFilter = "all" | MatchStatus;

export const MATCH_SIGNAL_ORDER: MatchSignalKey[] = [
  "required_skills",
  "relevant_experience",
  "preferred_skills",
  "education",
  "certifications",
];

export const MATCH_SIGNAL_META: Record<
  MatchSignalKey,
  { label: string; description: string }
> = {
  required_skills: {
    label: "Required skills",
    description: "Weighted coverage of the job's required skills.",
  },
  relevant_experience: {
    label: "Relevant experience",
    description: "Documented dated experience compared with the posted range.",
  },
  preferred_skills: {
    label: "Preferred skills",
    description: "Coverage of the job's preferred skills.",
  },
  education: {
    label: "Education",
    description:
      "Highest detected education level compared with the job requirement.",
  },
  certifications: {
    label: "Certifications",
    description:
      "Required certifications matched against extracted certifications.",
  },
};

export const MATCH_STATUS_FILTER_OPTIONS: Array<{
  value: MatchStatusFilter;
  label: string;
}> = [
  { value: "all", label: "All match statuses" },
  ...(
    Object.entries(MATCH_STATUS_META) as Array<
      [MatchStatus, { label: string; variant: string }]
    >
  ).map(([value, meta]) => ({ value, label: meta.label })),
];

export const EVIDENCE_SOURCE_LABELS: Record<EvidenceSource, string> = {
  skills: "Skills",
  additional_information: "Additional information",
  work_experience: "Work experience",
  projects: "Projects",
};

export const EVIDENCE_TYPE_LABELS: Record<EvidenceType, string> = {
  direct: "Direct",
  inferred: "Inferred",
};

export const EXPERIENCE_COMPARISON_LABELS: Record<
  NonNullable<ExperienceSignal["comparison"]>,
  string
> = {
  below_minimum: "Below minimum",
  meets_minimum: "Meets minimum",
  within_range: "Within range",
  above_maximum: "Above maximum",
};

export const EDUCATION_COMPARISON_LABELS: Record<
  NonNullable<EducationSignal["comparison"]>,
  string
> = {
  below_requirement: "Below requirement",
  meets_requirement: "Meets requirement",
  exceeds_requirement: "Exceeds requirement",
  no_education_evidence: "No education evidence",
};

export const SIGNAL_REASON_LABELS: Record<string, string> = {
  no_required_skills: "No required skills configured",
  no_preferred_skills: "No preferred skills configured",
  no_experience_range: "No experience range configured",
  experience_dates_unavailable: "Role dates unavailable",
  education_requirement_unavailable: "No education requirement configured",
  certification_requirement_unavailable:
    "No certification requirement configured",
};

const UNAVAILABLE_MATCH_MESSAGES: Record<MatchStatus, string> = {
  matched:
    "The backend did not return detailed score evidence for this candidate.",
  insufficient_job_requirements:
    "No overall score was produced because no positive-weight job signal could be evaluated.",
  no_extraction:
    "No extraction attempt exists for the candidate's resumes on this job.",
  extraction_pending: "The candidate's latest extraction attempt is pending.",
  extraction_processing:
    "The candidate's latest extraction attempt is processing.",
  extraction_failed:
    "The candidate's latest extraction attempt failed; no valid completed extraction is available.",
  extraction_invalid:
    "The candidate's latest extraction attempt completed, but the stored profile failed validation.",
};

const numberFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

export function formatMatchNumber(value: number): string {
  return numberFormatter.format(value);
}

export function formatMatchPercent(value: number): string {
  return `${formatMatchNumber(value)}%`;
}

export function formatCategoryScore(score: number | null): string {
  return score === null ? "Not evaluated" : formatMatchPercent(score * 100);
}

export function formatOptionalRatio(
  value: number | null | undefined,
  unavailableLabel = "Not available"
): string {
  return value == null ? unavailableLabel : formatMatchPercent(value * 100);
}

export function formatContribution(value: number | null): string {
  return value === null
    ? "Not evaluated"
    : `${formatMatchNumber(value)} pts`;
}

export function formatAppliedWeight(
  signal: Pick<SignalScore, "status" | "applied_weight">
): string {
  if (signal.status === "not_evaluated") {
    return "0% (not applied)";
  }
  return formatMatchPercent(signal.applied_weight);
}

export function getSignalReasonLabel(
  reasonCode: string | null
): string | null {
  if (!reasonCode) return null;
  return SIGNAL_REASON_LABELS[reasonCode] ?? null;
}

export function getMatchDisplayName(
  match: Pick<CandidateMatchRead, "full_name">
): string {
  const name = match.full_name?.trim();
  return name ? name : "Unnamed candidate";
}

export function getUnavailableMatchExplanation(
  match: Pick<
    CandidateMatchRead,
    "match_status" | "missing_or_insufficient_evidence"
  >
): string {
  const firstNote = match.missing_or_insufficient_evidence[0]?.trim();
  return firstNote || UNAVAILABLE_MATCH_MESSAGES[match.match_status];
}

export function isSafeEntityId(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]+$/.test(value);
}

export function getCandidateProfileHref(
  candidateId: string | null | undefined
): string | null {
  return isSafeEntityId(candidateId) ? `/candidates/${candidateId}` : null;
}

export function getResumeHref(
  resumeId: string | null | undefined
): string | null {
  return isSafeEntityId(resumeId) ? `/resumes/${resumeId}` : null;
}

export function getMatchSortLabel(
  sortBy: MatchSortField,
  sortOrder: MatchSortOrder
): string {
  if (sortBy === "created_at") {
    return sortOrder === "desc"
      ? "Candidate added date · Newest first"
      : "Candidate added date · Oldest first";
  }
  return sortOrder === "desc"
    ? "Overall score · High to low"
    : "Overall score · Low to high";
}
