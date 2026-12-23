import { Calendar, Clock, MessageSquare, User } from "lucide-react";
import { Badge, Button, Card, CardContent } from "@/components/ui";
import {
  formatDurationMinutes,
  groupInterviewsByDate,
  INTERVIEW_ROUND_LABELS,
  INTERVIEW_STATUS_META,
  INTERVIEW_TYPE_LABELS,
} from "@/lib/interviews/labels";
import type { InterviewRead } from "@/lib/types/api";

function formatTimeOnly(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function InterviewAgendaView({
  interviews,
  onSelect,
}: {
  interviews: InterviewRead[];
  onSelect: (interview: InterviewRead) => void;
}) {
  const groups = groupInterviewsByDate(interviews);

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <Card key={group.dateKey} className="overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-subtle px-5 py-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-brand-600" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-text-primary">
                {group.label}
              </h3>
            </div>
            <Badge size="sm" variant="neutral">
              {group.items.length}{" "}
              {group.items.length === 1 ? "interview" : "interviews"}
            </Badge>
          </div>
          <CardContent className="p-0">
            <ul className="divide-y divide-border-subtle/80">
              {group.items.map((item) => {
                const statusMeta = INTERVIEW_STATUS_META[item.status];
                return (
                  <li
                    key={item.id}
                    className="flex flex-col gap-3 px-5 py-4 transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-subtle/60 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-start gap-4">
                      <div className="w-20 shrink-0">
                        <p className="text-sm font-semibold text-text-primary tabular-nums">
                          {formatTimeOnly(item.scheduled_at)}
                        </p>
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-text-muted tabular-nums">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatDurationMinutes(item.duration_minutes)}
                        </p>
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold text-text-primary">
                            {item.title}
                          </p>
                          <Badge size="sm" variant={statusMeta.variant} dot>
                            {statusMeta.label}
                          </Badge>
                        </div>
                        <p className="truncate text-xs text-text-secondary">
                          {item.candidate_name ??
                            item.candidate_email ??
                            "Unnamed candidate"}{" "}
                          · {item.job_title}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                          <span>
                            {INTERVIEW_ROUND_LABELS[item.interview_round]}
                          </span>
                          <span>·</span>
                          <span>
                            {INTERVIEW_TYPE_LABELS[item.interview_type]}
                          </span>
                          {item.interviewer_email ? (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <User className="h-3 w-3" aria-hidden="true" />
                                {item.interviewer_email}
                              </span>
                            </>
                          ) : null}
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <MessageSquare className="h-3 w-3" aria-hidden="true" />
                            {item.feedback_count} feedback
                          </span>
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onSelect(item)}
                    >
                      View details
                    </Button>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
