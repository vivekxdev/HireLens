import type { BadgeVariant } from "@/components/ui";
import type {
  InterviewRead,
  InterviewRecommendation,
  InterviewRound,
  InterviewStatus,
  InterviewType,
} from "@/lib/types/api";

export const INTERVIEW_ROUND_LABELS: Record<InterviewRound, string> = {
  screening: "Screening",
  technical: "Technical",
  system_design: "System Design",
  behavioral: "Behavioral",
  managerial: "Managerial",
  final: "Final Round",
  other: "Other",
};

export const INTERVIEW_ROUND_OPTIONS: Array<{
  value: InterviewRound;
  label: string;
}> = (Object.entries(INTERVIEW_ROUND_LABELS) as Array<[InterviewRound, string]>).map(
  ([value, label]) => ({ value, label })
);

export const INTERVIEW_TYPE_LABELS: Record<InterviewType, string> = {
  video: "Video call",
  phone: "Phone call",
  in_person: "In person",
  panel: "Panel",
  technical_test: "Technical test",
};

export const INTERVIEW_TYPE_OPTIONS: Array<{
  value: InterviewType;
  label: string;
}> = (Object.entries(INTERVIEW_TYPE_LABELS) as Array<[InterviewType, string]>).map(
  ([value, label]) => ({ value, label })
);

export const INTERVIEW_STATUS_META: Record<
  InterviewStatus,
  { label: string; variant: BadgeVariant }
> = {
  scheduled: { label: "Scheduled", variant: "info" },
  completed: { label: "Completed", variant: "success" },
  cancelled: { label: "Cancelled", variant: "danger" },
  no_show: { label: "No show", variant: "warning" },
};

export const INTERVIEW_STATUS_OPTIONS: Array<{
  value: InterviewStatus;
  label: string;
}> = (
  Object.entries(INTERVIEW_STATUS_META) as Array<
    [InterviewStatus, { label: string; variant: BadgeVariant }]
  >
).map(([value, meta]) => ({ value, label: meta.label }));

export const RECOMMENDATION_META: Record<
  InterviewRecommendation,
  { label: string; variant: BadgeVariant }
> = {
  strong_hire: { label: "Strong hire", variant: "success" },
  hire: { label: "Hire", variant: "success" },
  neutral: { label: "Neutral", variant: "neutral" },
  no_hire: { label: "No hire", variant: "warning" },
  strong_no_hire: { label: "Strong no hire", variant: "danger" },
};

export const RECOMMENDATION_OPTIONS: Array<{
  value: InterviewRecommendation;
  label: string;
}> = (
  Object.entries(RECOMMENDATION_META) as Array<
    [InterviewRecommendation, { label: string; variant: BadgeVariant }]
  >
).map(([value, meta]) => ({ value, label: meta.label }));

export function canSubmitFeedback(status: InterviewStatus): boolean {
  return status === "scheduled" || status === "completed";
}

export function isInterviewTerminal(status: InterviewStatus): boolean {
  return status !== "scheduled";
}

export function formatDurationMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hrs = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `${hrs} hr` : `${hrs} hr ${rem} min`;
}

export function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function toIsoWithTimezone(datetimeLocal: string): string | null {
  if (!datetimeLocal) return null;
  const date = new Date(datetimeLocal);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function groupInterviewsByDate(
  items: InterviewRead[]
): Array<{ dateKey: string; label: string; items: InterviewRead[] }> {
  const map = new Map<string, { label: string; items: InterviewRead[] }>();
  for (const item of items) {
    const date = new Date(item.scheduled_at);
    const key = Number.isNaN(date.getTime())
      ? "unknown"
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
          2,
          "0"
        )}-${String(date.getDate()).padStart(2, "0")}`;
    const label = Number.isNaN(date.getTime())
      ? "Date unavailable"
      : new Intl.DateTimeFormat("en-US", {
          weekday: "long",
          month: "short",
          day: "numeric",
          year: "numeric",
        }).format(date);
    const bucket = map.get(key);
    if (bucket) {
      bucket.items.push(item);
    } else {
      map.set(key, { label, items: [item] });
    }
  }
  return Array.from(map.entries()).map(([dateKey, group]) => ({
    dateKey,
    label: group.label,
    items: group.items,
  }));
}

export function isMeetingUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^https?:\/\//i.test(value.trim());
}
