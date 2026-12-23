import type { BadgeVariant } from "@/components/ui/badge";
import type {
  ApplicationStatus,
  CandidateApplicationHistoryRead,
  DecisionAction,
  HistoryAction,
} from "@/lib/types/api";

export const MAX_WORKFLOW_REASON_LENGTH = 1000;

export const APPLICATION_STATUS_META: Record<
  ApplicationStatus,
  { label: string; variant: BadgeVariant; description: string }
> = {
  new: {
    label: "New",
    variant: "neutral",
    description: "No hiring stage selected yet for this job.",
  },
  shortlisted: {
    label: "Shortlisted",
    variant: "brand",
    description: "Saved by a recruiter for further review or interview.",
  },
  interview: {
    label: "Interview",
    variant: "info",
    description: "Moved forward into the interview stage.",
  },
  selected: {
    label: "Selected",
    variant: "warning",
    description: "Selected for offer consideration.",
  },
  hired: {
    label: "Hired",
    variant: "success",
    description: "Final outcome: candidate hired for this job.",
  },
  rejected: {
    label: "Rejected",
    variant: "danger",
    description: "Final outcome: candidate not moving forward for this job.",
  },
  withdrawn: {
    label: "Withdrawn",
    variant: "neutral",
    description: "Final outcome: candidate withdrew from consideration.",
  },
};

/**
 * Exact mirror of backend RecruiterWorkflowService.ALLOWED_TRANSITIONS.
 */
export const ALLOWED_TRANSITIONS: Record<
  ApplicationStatus,
  readonly ApplicationStatus[]
> = {
  new: ["shortlisted", "rejected", "withdrawn"],
  shortlisted: ["interview", "rejected", "withdrawn", "new"],
  interview: ["selected", "rejected", "withdrawn"],
  selected: ["hired", "rejected", "withdrawn"],
  hired: [],
  rejected: [],
  withdrawn: [],
};

/**
 * Exact mirror of backend RecruiterWorkflowService.DECISION_TARGET_STATUS.
 */
export const DECISION_TARGET_STATUS: Record<DecisionAction, ApplicationStatus> =
  {
    move_to_interview: "interview",
    select: "selected",
    reject: "rejected",
    hire: "hired",
    withdraw: "withdrawn",
  };

export const TERMINAL_STATUSES: ReadonlySet<ApplicationStatus> = new Set([
  "hired",
  "rejected",
  "withdrawn",
]);

export const DECISION_META: Record<
  DecisionAction,
  {
    label: string;
    confirmLabel: string;
    description: string;
    variant: "primary" | "outline" | "danger";
    isTerminal: boolean;
  }
> = {
  move_to_interview: {
    label: "Move to interview",
    confirmLabel: "Move to interview",
    description: "Advance this candidate to the interview stage for this job.",
    variant: "primary",
    isTerminal: false,
  },
  select: {
    label: "Select candidate",
    confirmLabel: "Select candidate",
    description: "Mark this candidate as selected for this job.",
    variant: "primary",
    isTerminal: false,
  },
  hire: {
    label: "Hire candidate",
    confirmLabel: "Confirm hire",
    description:
      "Record an explicit hire decision. Hired is a final status and cannot be changed later.",
    variant: "primary",
    isTerminal: true,
  },
  reject: {
    label: "Reject",
    confirmLabel: "Confirm rejection",
    description:
      "Record an explicit recruiter rejection. Rejected is a final status and cannot be changed later.",
    variant: "danger",
    isTerminal: true,
  },
  withdraw: {
    label: "Mark withdrawn",
    confirmLabel: "Confirm withdrawal",
    description:
      "Record that the candidate withdrew from this job. Withdrawn is a final status and cannot be changed later.",
    variant: "outline",
    isTerminal: true,
  },
};

export const DECISION_ORDER: readonly DecisionAction[] = [
  "move_to_interview",
  "select",
  "hire",
  "reject",
  "withdraw",
];

export const HISTORY_ACTION_LABELS: Record<HistoryAction, string> = {
  shortlist_added: "Added to shortlist",
  shortlist_removed: "Removed from shortlist",
  status_updated: "Status updated",
  move_to_interview: "Moved to interview",
  select: "Selected",
  reject: "Rejected",
  hire: "Hired",
  withdraw: "Marked withdrawn",
};

export function isTerminalStatus(status: ApplicationStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function getAllowedNextStatuses(
  status: ApplicationStatus
): readonly ApplicationStatus[] {
  return ALLOWED_TRANSITIONS[status];
}

export function getAvailableDecisions(
  status: ApplicationStatus
): DecisionAction[] {
  const allowed = new Set(ALLOWED_TRANSITIONS[status]);
  return DECISION_ORDER.filter((decision) =>
    allowed.has(DECISION_TARGET_STATUS[decision])
  );
}

/**
 * The backend returns history ordered oldest first. When history exists,
 * the last entry's new_status is the candidate's current status for that job.
 * When empty, the backend treats the candidate's implicit status as "new".
 */
export function deriveCurrentStatusFromHistory(
  history: readonly CandidateApplicationHistoryRead[]
): ApplicationStatus {
  if (history.length === 0) return "new";
  return history[history.length - 1].new_status;
}

export function formatRecruiterActor(
  recruiterUserId: string,
  currentUserId?: string | null
): string {
  if (currentUserId && recruiterUserId === currentUserId) {
    return "You";
  }
  const compact =
    recruiterUserId.length > 12
      ? `${recruiterUserId.slice(0, 8)}…`
      : recruiterUserId;
  return `Recruiter (${compact})`;
}
