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
import type { FunnelStageRead, HiringFunnelRead } from "@/lib/types/api";
import { cn } from "@/lib/utils";

const STAGE_BAR_COLORS: Record<FunnelStageRead["stage"], string> = {
  entered_workflow: "bg-brand-600",
  shortlisted: "bg-brand-500",
  interview: "bg-accent-500",
  selected: "bg-info-600",
  hired: "bg-success-600",
  rejected: "bg-danger-500",
  withdrawn: "bg-warning-500",
};

function fmtPct(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

export function HiringFunnelChart({
  data,
  isLoading,
  error,
  onRetry,
}: {
  data: HiringFunnelRead | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle>Hiring funnel</CardTitle>
            <CardDescription>
              Distinct job-candidate pairs that ever reached each stage vs.
              current status.
            </CardDescription>
          </div>
          {data ? (
            <Badge size="sm" variant="brand">
              {data.entered_workflow} entered
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="space-y-3" aria-busy="true">
            {Array.from({ length: 5 }).map((_, idx) => (
              <Skeleton key={idx} className="h-9 w-full" />
            ))}
          </div>
        ) : error ? (
          <ErrorState
            title="Could not load hiring funnel"
            description={error}
            onRetry={onRetry}
          />
        ) : !data || data.entered_workflow === 0 ? (
          <div className="rounded-[var(--radius-control)] border border-dashed border-border-strong bg-surface-subtle/60 px-4 py-8 text-center text-sm text-text-secondary">
            No candidates have entered the recruitment workflow in this date
            range.
          </div>
        ) : (
          <div className="space-y-4">
            <ul className="space-y-3.5">
              {data.stages.map((stage) => {
                const widthPct =
                  data.entered_workflow > 0
                    ? Math.min(
                        100,
                        Math.max(
                          stage.count > 0 ? 4 : 0,
                          (stage.count / data.entered_workflow) * 100
                        )
                      )
                    : 0;
                return (
                  <li key={stage.stage} className="space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-text-primary">
                        {stage.label}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 text-text-secondary tabular-nums">
                        <span className="font-semibold text-text-primary">
                          {stage.count}
                        </span>
                        <span className="text-[11px] text-text-muted">
                          (current: {stage.current_count})
                        </span>
                        <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium text-text-body">
                          {fmtPct(stage.conversion_from_entered_pct)}
                        </span>
                        {stage.conversion_from_previous_pct !== null ? (
                          <span className="text-[11px] text-text-muted">
                            step {fmtPct(stage.conversion_from_previous_pct)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div
                      className="h-2.5 w-full overflow-hidden rounded-full bg-surface-muted"
                      aria-hidden="true"
                    >
                      <div
                        className={cn(
                          "h-full rounded-full transition-[width] duration-300",
                          STAGE_BAR_COLORS[stage.stage]
                        )}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="border-t border-border-subtle/70 pt-3 text-[11px] leading-relaxed text-text-muted">
              {data.methodology_note}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
