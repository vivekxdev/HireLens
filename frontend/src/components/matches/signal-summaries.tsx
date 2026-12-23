import { Badge } from "@/components/ui";
import { formatEducationLevel, formatExperienceRange } from "@/lib/jobs/labels";
import {
  EDUCATION_COMPARISON_LABELS,
  EXPERIENCE_COMPARISON_LABELS,
  formatCategoryScore,
  formatMatchNumber,
  getSignalReasonLabel,
} from "@/lib/matches/labels";
import type {
  CertificationSignal,
  EducationSignal,
  ExperienceSignal,
} from "@/lib/types/api";

const unavailableText =
  "Detailed evidence is unavailable until this candidate has a scored extraction.";

function NotEvaluated({
  reasonCode,
}: {
  reasonCode: string | null;
}) {
  const reason = getSignalReasonLabel(reasonCode);
  return (
    <div className="space-y-0.5 text-xs">
      <p className="font-medium text-text-body">Not evaluated</p>
      {reason ? <p className="text-text-secondary">{reason}</p> : null}
    </div>
  );
}

export function ExperienceSummary({
  signal,
}: {
  signal: ExperienceSignal | null;
}) {
  if (!signal) {
    return <p className="text-xs text-text-secondary">{unavailableText}</p>;
  }
  if (signal.status === "not_evaluated") {
    return <NotEvaluated reasonCode={signal.reason_code} />;
  }

  return (
    <div className="space-y-0.5 text-xs">
      <p className="font-medium text-text-primary">
        Category score: {formatCategoryScore(signal.score)}
      </p>
      <p className="text-text-body">
        {signal.candidate_experience_years !== null
          ? `${formatMatchNumber(signal.candidate_experience_years)} documented ${
              signal.candidate_experience_years === 1 ? "year" : "years"
            }`
          : "Documented years not available"}
      </p>
      <p className="text-text-secondary">
        {signal.comparison
          ? EXPERIENCE_COMPARISON_LABELS[signal.comparison]
          : "Comparison not available"}{" "}
        · Required{" "}
        {formatExperienceRange(
          signal.required_min_years,
          signal.required_max_years
        )}
      </p>
      {signal.roles_without_usable_dates > 0 ? (
        <p className="text-text-secondary">
          {signal.roles_without_usable_dates} of {signal.roles_total}{" "}
          {signal.roles_total === 1 ? "role" : "roles"} lacked usable dates
        </p>
      ) : null}
    </div>
  );
}

export function EducationSummary({
  signal,
}: {
  signal: EducationSignal | null;
}) {
  if (!signal) {
    return <p className="text-xs text-text-secondary">{unavailableText}</p>;
  }
  if (signal.status === "not_evaluated") {
    return <NotEvaluated reasonCode={signal.reason_code} />;
  }

  const detected =
    signal.candidate_degree ??
    (signal.candidate_level
      ? formatEducationLevel(signal.candidate_level)
      : "No education evidence detected");

  return (
    <div className="space-y-0.5 text-xs">
      <p className="font-medium text-text-primary">
        Category score: {formatCategoryScore(signal.score)}
      </p>
      <p className="text-text-body">{detected}</p>
      <p className="text-text-secondary">
        {signal.comparison
          ? EDUCATION_COMPARISON_LABELS[signal.comparison]
          : "Comparison not available"}{" "}
        · Required {formatEducationLevel(signal.required_level)}
      </p>
    </div>
  );
}

function CertificationChips({
  items,
  variant,
}: {
  items: string[];
  variant: "success" | "danger";
}) {
  if (items.length === 0) {
    return <span className="text-xs text-text-muted">None</span>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item, index) => (
        <Badge key={`${item}-${index}`} variant={variant}>
          {item}
        </Badge>
      ))}
    </div>
  );
}

export function CertificationsSummary({
  signal,
}: {
  signal: CertificationSignal | null;
}) {
  if (!signal) {
    return <p className="text-xs text-text-secondary">{unavailableText}</p>;
  }
  if (signal.status === "not_evaluated") {
    return <NotEvaluated reasonCode={signal.reason_code} />;
  }

  return (
    <div className="space-y-1.5 text-xs">
      <p className="font-medium text-text-primary">
        Category score: {formatCategoryScore(signal.score)}
      </p>
      <div className="space-y-1">
        <p className="text-text-secondary">Matched certifications</p>
        <CertificationChips
          items={signal.matched_certifications}
          variant="success"
        />
      </div>
      <div className="space-y-1">
        <p className="text-text-secondary">Missing certifications</p>
        <CertificationChips
          items={signal.missing_certifications}
          variant="danger"
        />
      </div>
    </div>
  );
}
