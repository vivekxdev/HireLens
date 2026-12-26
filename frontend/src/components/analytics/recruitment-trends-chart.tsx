import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  Skeleton,
} from "@/components/ui";
import type {
  AnalyticsGranularity,
  AnalyticsTrendsRead,
} from "@/lib/types/api";
import { cn } from "@/lib/utils";

const GRANULARITY_OPTIONS: Array<{
  value: AnalyticsGranularity;
  label: string;
}> = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

export function RecruitmentTrendsChart({
  data,
  granularity,
  onGranularityChange,
  isLoading,
  error,
  onRetry,
}: {
  data: AnalyticsTrendsRead | null;
  granularity: AnalyticsGranularity;
  onGranularityChange: (g: AnalyticsGranularity) => void;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  // Merge all periods from real API buckets
  const merged = (() => {
    if (!data) return [];
    const map = new Map<
      string,
      { period: string; candidates: number; interviews: number; hires: number }
    >();
    const touch = (period: string) => {
      let row = map.get(period);
      if (!row) {
        row = { period, candidates: 0, interviews: 0, hires: 0 };
        map.set(period, row);
      }
      return row;
    };
    for (const p of data.candidates) touch(p.period).candidates = p.count;
    for (const p of data.interviews) touch(p.period).interviews = p.count;
    for (const p of data.hires) touch(p.period).hires = p.count;
    return Array.from(map.values()).sort((a, b) =>
      a.period.localeCompare(b.period)
    );
  })();

  const maxValue = merged.reduce(
    (max, row) => Math.max(max, row.candidates, row.interviews, row.hires),
    1
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Recruitment trends</CardTitle>
            <CardDescription>
              Real-time buckets of candidates added, interviews scheduled, and
              hires recorded.
            </CardDescription>
          </div>
          <div
            role="group"
            aria-label="Trend granularity"
            className="inline-flex self-start rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle p-1"
          >
            {GRANULARITY_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={granularity === option.value}
                onClick={() => onGranularityChange(option.value)}
                className={cn(
                  "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--hl-duration-fast)]",
                  granularity === option.value
                    ? "bg-surface text-brand-700 shadow-[var(--shadow-xs)]"
                    : "text-text-secondary hover:text-text-primary"
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-56 w-full" />
        ) : error ? (
          <ErrorState
            title="Could not load recruitment trends"
            description={error}
            onRetry={onRetry}
          />
        ) : merged.length === 0 ? (
          <div className="rounded-[var(--radius-control)] border border-dashed border-border-strong bg-surface-subtle/60 px-4 py-10 text-center text-sm text-text-secondary">
            No trend activity recorded in the selected date range.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-4 text-xs text-text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-brand-600" aria-hidden="true" />
                Candidates
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-accent-500" aria-hidden="true" />
                Interviews
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-success-600" aria-hidden="true" />
                Hires
              </span>
            </div>

            <div className="overflow-x-auto pb-2">
              <div
                role="img"
                aria-label={`Recruitment trends bar chart across ${merged.length} ${merged.length === 1 ? "period" : "periods"}`}
                aria-describedby="recruitment-trends-summary"
                className="flex min-w-max items-end gap-4 border-b border-border-subtle pt-4"
              >
                {merged.map((row) => (
                  <div
                    key={row.period}
                    className="flex w-20 shrink-0 flex-col items-center gap-2"
                  >
                    <div className="flex h-40 w-full items-end justify-center gap-1.5" aria-hidden="true">
                      <div
                        title={`Candidates: ${row.candidates}`}
                        className="w-4 rounded-t bg-brand-600 transition-[height] duration-300"
                        style={{
                          height: `${row.candidates > 0 ? Math.max(6, (row.candidates / maxValue) * 100) : 0}%`,
                        }}
                      />
                      <div
                        title={`Interviews: ${row.interviews}`}
                        className="w-4 rounded-t bg-accent-500 transition-[height] duration-300"
                        style={{
                          height: `${row.interviews > 0 ? Math.max(6, (row.interviews / maxValue) * 100) : 0}%`,
                        }}
                      />
                      <div
                        title={`Hires: ${row.hires}`}
                        className="w-4 rounded-t bg-success-600 transition-[height] duration-300"
                        style={{
                          height: `${row.hires > 0 ? Math.max(6, (row.hires / maxValue) * 100) : 0}%`,
                        }}
                      />
                    </div>
                    <span className="pb-2 text-[11px] font-medium text-text-secondary tabular-nums">
                      {row.period}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <table id="recruitment-trends-summary" className="sr-only">
              <caption>Recruitment trends data summary</caption>
              <thead>
                <tr>
                  <th scope="col">Period</th>
                  <th scope="col">Candidates</th>
                  <th scope="col">Interviews</th>
                  <th scope="col">Hires</th>
                </tr>
              </thead>
              <tbody>
                {merged.map((row) => (
                  <tr key={row.period}>
                    <th scope="row">{row.period}</th>
                    <td>{row.candidates}</td>
                    <td>{row.interviews}</td>
                    <td>{row.hires}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
