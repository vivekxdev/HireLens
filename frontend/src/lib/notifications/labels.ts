import type { BadgeProps } from "@/components/ui/badge";
import type { NotificationType } from "@/lib/types/api";

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  interview_scheduled: "Interview scheduled",
  interview_rescheduled: "Interview rescheduled",
  interview_cancelled: "Interview cancelled",
  interview_completed: "Interview completed",
  interview_no_show: "Interview no-show",
  candidate_added: "Candidate added",
  candidate_shortlisted: "Shortlisted",
  candidate_removed_from_shortlist: "Shortlist removed",
  candidate_status_changed: "Status updated",
  hiring_decision_recorded: "Hiring decision",
  resume_processing_completed: "Resume processed",
  resume_processing_failed: "Resume failed",
  job_created: "Job created",
  job_status_changed: "Job status",
  job_archived: "Job archived",
  team_member_added: "Team member added",
};

export const NOTIFICATION_TYPE_BADGE_VARIANT: Record<
  NotificationType,
  NonNullable<BadgeProps["variant"]>
> = {
  interview_scheduled: "info",
  interview_rescheduled: "warning",
  interview_cancelled: "danger",
  interview_completed: "success",
  interview_no_show: "warning",
  candidate_added: "brand",
  candidate_shortlisted: "brand",
  candidate_removed_from_shortlist: "neutral",
  candidate_status_changed: "info",
  hiring_decision_recorded: "success",
  resume_processing_completed: "success",
  resume_processing_failed: "danger",
  job_created: "brand",
  job_status_changed: "warning",
  job_archived: "neutral",
  team_member_added: "info",
};

export const NOTIFICATION_TYPE_OPTIONS: Array<{
  value: NotificationType;
  label: string;
}> = (Object.keys(NOTIFICATION_TYPE_LABELS) as NotificationType[]).map(
  (value) => ({
    value,
    label: NOTIFICATION_TYPE_LABELS[value],
  })
);

export function formatUnreadBadge(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? "99+" : String(Math.floor(count));
}

export function sanitizeNotificationActionUrl(
  url: string | null | undefined
): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (trimmed.includes("\\") || trimmed.includes("://")) return null;
  return trimmed;
}
