import { cn } from "@/lib/utils";
import { formatMatchPercent } from "@/lib/matches/labels";

export function MatchScoreIndicator({
  score,
  size = "md",
  className,
}: {
  score: number | null;
  size?: "sm" | "md";
  className?: string;
}) {
  const value =
    score === null ? null : Math.min(100, Math.max(0, score));
  const display = value === null ? "No score" : formatMatchPercent(value);
  const dimension = size === "sm" ? "h-14 w-14" : "h-20 w-20";
  const textSize = size === "sm" ? "text-[11px]" : "text-sm";

  return (
    <div
      className={cn("flex shrink-0 items-center justify-center", className)}
    >
      <span className="sr-only">Overall match score: </span>
      <div className={cn("relative", dimension)}>
        <svg
          viewBox="0 0 48 48"
          className="h-full w-full"
          aria-hidden="true"
        >
          <circle
            cx="24"
            cy="24"
            r="20.5"
            fill="none"
            strokeWidth="4"
            className="stroke-border-subtle"
          />
          {value !== null ? (
            <circle
              cx="24"
              cy="24"
              r="20.5"
              fill="none"
              strokeWidth="4"
              pathLength={100}
              strokeDasharray={`${value} ${100 - value}`}
              strokeLinecap={value > 0 ? "round" : "butt"}
              transform="rotate(-90 24 24)"
              className="stroke-brand-600"
            />
          ) : null}
        </svg>
        <div className="absolute inset-0 flex items-center justify-center px-1 text-center">
          <span
            className={cn(
              "font-bold tracking-tight text-text-primary tabular-nums",
              value === null
                ? "text-[10px] font-semibold text-text-secondary"
                : textSize
            )}
          >
            {display}
          </span>
        </div>
      </div>
    </div>
  );
}
