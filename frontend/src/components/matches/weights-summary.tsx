import { Badge } from "@/components/ui";
import {
  formatAppliedWeight,
  formatCategoryScore,
  formatContribution,
  formatMatchPercent,
  getSignalReasonLabel,
  MATCH_SIGNAL_META,
  MATCH_SIGNAL_ORDER,
} from "@/lib/matches/labels";
import type { MatchWeights, SignalBreakdown } from "@/lib/types/api";
import { cn } from "@/lib/utils";

export function ConfiguredWeightsCard({
  weights,
  appliedWeights,
  className,
}: {
  weights: MatchWeights;
  appliedWeights?: Record<string, number> | null;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-[var(--radius-card)] border border-border-subtle bg-surface px-5 py-4 shadow-[var(--shadow-card)]",
        className
      )}
    >
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">
            Configured matching weights
          </h2>
          <p className="text-xs text-text-secondary">
            Server-configured signal weights (sum to 100%). When a signal cannot
            be evaluated for a job or candidate, its weight is redistributed
            across the remaining evaluated signals.
          </p>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {MATCH_SIGNAL_ORDER.map((signalKey) => {
          const configured = weights[signalKey];
          const applied =
            appliedWeights && signalKey in appliedWeights
              ? appliedWeights[signalKey]
              : undefined;
          return (
            <div
              key={signalKey}
              className="rounded-[var(--radius-control)] border border-border-subtle/60 bg-surface-subtle/80 px-3 py-2.5"
            >
              <dt className="text-[11px] font-medium text-text-secondary">
                {MATCH_SIGNAL_META[signalKey].label}
              </dt>
              <dd className="mt-1 flex items-baseline gap-2">
                <span className="text-base font-bold text-text-primary tabular-nums">
                  {formatMatchPercent(configured)}
                </span>
                {applied !== undefined ? (
                  <span className="text-[11px] text-text-secondary tabular-nums">
                    applied {formatMatchPercent(applied)}
                  </span>
                ) : null}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

export function ScoreBreakdownPanel({
  signals,
  overallScore,
}: {
  signals: SignalBreakdown;
  overallScore: number | null;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-text-primary">
            Signal score breakdown
          </h3>
          <p className="text-xs text-text-secondary">
            Raw category score reflects performance inside that signal (0–100%).
            Weighted contribution reflects points contributed toward the overall
            match score after weight redistribution.
          </p>
        </div>
        <p className="shrink-0 text-xs font-semibold text-text-body tabular-nums">
          Overall:{" "}
          {overallScore === null
            ? "No score"
            : `${formatMatchPercent(overallScore)} (${overallScore.toFixed(2)} pts)`}
        </p>
      </div>

      <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border-subtle">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="border-b border-border-subtle bg-surface-subtle text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
            <tr>
              <th className="px-4 py-2.5">Signal</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5 text-right">Configured weight</th>
              <th className="px-3 py-2.5 text-right">Applied weight</th>
              <th className="px-3 py-2.5 text-right">Raw score</th>
              <th className="px-4 py-2.5 text-right">Weighted contribution</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle/70 bg-surface">
            {MATCH_SIGNAL_ORDER.map((signalKey) => {
              const signal = signals[signalKey];
              const meta = MATCH_SIGNAL_META[signalKey];
              const reasonLabel = getSignalReasonLabel(signal.reason_code);
              const isEvaluated = signal.status === "evaluated";
              const rawPercent =
                isEvaluated && signal.score !== null
                  ? Math.min(100, Math.max(0, signal.score * 100))
                  : null;

              return (
                <tr key={signalKey} className="align-top">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-text-primary">{meta.label}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-text-secondary">
                      {signal.explanation}
                    </p>
                    {rawPercent !== null ? (
                      <div
                        className="mt-2 h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-surface-muted"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full bg-brand-600"
                          style={{ width: `${rawPercent}%` }}
                        />
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-3">
                    <Badge
                      variant={isEvaluated ? "success" : "neutral"}
                      dot
                    >
                      {isEvaluated ? "Evaluated" : "Not evaluated"}
                    </Badge>
                    {reasonLabel ? (
                      <p className="mt-1 text-[11px] text-text-secondary">
                        {reasonLabel}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 text-right font-medium text-text-body tabular-nums">
                    {formatMatchPercent(signal.configured_weight)}
                  </td>
                  <td className="px-3 py-3 text-right font-medium text-text-body tabular-nums">
                    {formatAppliedWeight(signal)}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-text-primary tabular-nums">
                    {formatCategoryScore(signal.score)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-brand-700 tabular-nums">
                    {formatContribution(signal.contribution)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
