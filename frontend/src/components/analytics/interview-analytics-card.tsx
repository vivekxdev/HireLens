import { Star } from "lucide-react";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  Skeleton,
} from "@/components/ui";
import {
  INTERVIEW_ROUND_LABELS,
  INTERVIEW_TYPE_LABELS,
  RECOMMENDATION_META,
} from "@/lib/interviews/labels";
import type {
  InterviewAnalyticsRead,
  InterviewRecommendation,
  InterviewRound,
  InterviewType,
} from "@/lib/types/api";

function AvgTile({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle/70 p-3">
      <p className="text-[11px] font-medium text-text-secondary">{label}</p>
      <p className="mt-1 inline-flex items-center gap-1 text-base font-bold text-text-primary tabular-nums">
        {value === null ? (
          <span className="text-sm font-medium text-text-muted">—</span>
        ) : (
          <>
            <Star
              className="h-3.5 w-3.5 fill-brand-500 text-brand-500"
              aria-hidden="true"
            />
            {value.toFixed(2)}
            <span className="text-xs font-normal text-text-muted">/5</span>
          </>
        )}
      </p>
    </div>
  );
}

export function InterviewAnalyticsCard({
  data,
  isLoading,
  error,
  onRetry,
}: {
  data: InterviewAnalyticsRead | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>Interview analytics</CardTitle>
            <CardDescription>
              Status outcomes, round distribution, and feedback averages.
            </CardDescription>
          </div>
          {data && data.completion_rate_pct !== null ? (
            <Badge size="sm" variant="success">
              {data.completion_rate_pct.toFixed(1)}% completion
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="space-y-3" aria-busy="true">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : error ? (
          <ErrorState
            title="Could not load interview analytics"
            description={error}
            onRetry={onRetry}
          />
        ) : !data || data.total_interviews === 0 ? (
          <div className="rounded-[var(--radius-control)] border border-dashed border-border-strong bg-surface-subtle/60 px-4 py-8 text-center text-sm text-text-secondary">
            No interviews recorded in this date range.
          </div>
        ) : (
          <div className="space-y-5">
            {/* Status breakdown */}
            <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-[var(--radius-control)] border border-info-200 bg-info-50/60 p-2.5 text-center">
                <dt className="text-[11px] font-medium text-info-700">
                  Scheduled
                </dt>
                <dd className="text-lg font-bold text-info-900 tabular-nums">
                  {data.scheduled_count}
                </dd>
              </div>
              <div className="rounded-[var(--radius-control)] border border-success-200 bg-success-50/60 p-2.5 text-center">
                <dt className="text-[11px] font-medium text-success-700">
                  Completed
                </dt>
                <dd className="text-lg font-bold text-success-900 tabular-nums">
                  {data.completed_count}
                </dd>
              </div>
              <div className="rounded-[var(--radius-control)] border border-danger-200 bg-danger-50/60 p-2.5 text-center">
                <dt className="text-[11px] font-medium text-danger-700">
                  Cancelled
                </dt>
                <dd className="text-lg font-bold text-danger-900 tabular-nums">
                  {data.cancelled_count}
                </dd>
              </div>
              <div className="rounded-[var(--radius-control)] border border-warning-200 bg-warning-50/60 p-2.5 text-center">
                <dt className="text-[11px] font-medium text-warning-800">
                  No show
                </dt>
                <dd className="text-lg font-bold text-warning-900 tabular-nums">
                  {data.no_show_count}
                </dd>
              </div>
            </dl>

            {/* Round & Type distributions */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-[0.04em] text-text-secondary">
                  By round
                </p>
                <ul className="space-y-1.5 text-xs">
                  {data.by_round.map((bucket) => (
                    <li
                      key={bucket.key}
                      className="flex items-center justify-between gap-2 rounded-md bg-surface-subtle px-2.5 py-1.5"
                    >
                      <span className="text-text-body">
                        {INTERVIEW_ROUND_LABELS[
                          bucket.key as InterviewRound
                        ] ?? bucket.key}
                      </span>
                      <span className="font-semibold text-text-primary tabular-nums">
                        {bucket.count}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-[0.04em] text-text-secondary">
                  By type
                </p>
                <ul className="space-y-1.5 text-xs">
                  {data.by_type.map((bucket) => (
                    <li
                      key={bucket.key}
                      className="flex items-center justify-between gap-2 rounded-md bg-surface-subtle px-2.5 py-1.5"
                    >
                      <span className="text-text-body">
                        {INTERVIEW_TYPE_LABELS[bucket.key as InterviewType] ??
                          bucket.key}
                      </span>
                      <span className="font-semibold text-text-primary tabular-nums">
                        {bucket.count}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Feedback ratings & recommendations */}
            <div className="space-y-3 border-t border-border-subtle/70 pt-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.04em] text-text-secondary">
                  Feedback ratings ({data.feedback_count})
                </p>
              </div>
              {data.feedback_count === 0 ? (
                <p className="text-xs text-text-muted">
                  No feedback scorecards submitted in this date range.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <AvgTile
                      label="Technical"
                      value={data.averages.technical_skills}
                    />
                    <AvgTile
                      label="Communication"
                      value={data.averages.communication}
                    />
                    <AvgTile
                      label="Problem solving"
                      value={data.averages.problem_solving}
                    />
                    <AvgTile label="Overall" value={data.averages.overall} />
                  </div>
                  {data.recommendations.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {data.recommendations.map((rec) => {
                        const meta =
                          RECOMMENDATION_META[
                            rec.key as InterviewRecommendation
                          ];
                        return (
                          <Badge
                            key={rec.key}
                            size="sm"
                            variant={meta?.variant ?? "neutral"}
                          >
                            {meta?.label ?? rec.key}: {rec.count}
                          </Badge>
                        );
                      })}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
