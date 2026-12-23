import { Badge } from "@/components/ui";
import {
  EVIDENCE_SOURCE_LABELS,
  EVIDENCE_TYPE_LABELS,
} from "@/lib/matches/labels";
import type { MatchedSkill, MissingSkill } from "@/lib/types/api";
import { cn } from "@/lib/utils";

function SkillChips({
  skills,
  variant,
}: {
  skills: string[];
  variant: "success" | "danger" | "neutral";
}) {
  if (skills.length === 0) {
    return <span className="text-xs text-text-muted">None</span>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {skills.map((skill, index) => (
        <Badge key={`${skill}-${index}`} variant={variant}>
          {skill}
        </Badge>
      ))}
    </div>
  );
}

export function SkillEvidence({
  matchedRequired,
  missingRequired,
  matchedPreferred,
  requiredEvaluated = true,
  preferredEvaluated = true,
  stacked = false,
  className,
}: {
  matchedRequired: string[];
  missingRequired: string[];
  matchedPreferred: string[];
  requiredEvaluated?: boolean;
  preferredEvaluated?: boolean;
  stacked?: boolean;
  className?: string;
}) {
  return (
    <dl
      className={cn(
        "grid gap-3 text-xs",
        stacked ? "grid-cols-1" : "sm:grid-cols-3",
        className
      )}
    >
      <div className="min-w-0 space-y-1.5">
        <dt className="font-medium text-text-secondary">Matched required skills</dt>
        <dd>
          {requiredEvaluated ? (
            <SkillChips skills={matchedRequired} variant="success" />
          ) : (
            <span className="text-xs text-text-secondary">Not evaluated</span>
          )}
        </dd>
      </div>
      <div className="min-w-0 space-y-1.5">
        <dt className="font-medium text-text-secondary">Missing required skills</dt>
        <dd>
          {requiredEvaluated ? (
            <SkillChips skills={missingRequired} variant="danger" />
          ) : (
            <span className="text-xs text-text-secondary">Not evaluated</span>
          )}
        </dd>
      </div>
      <div className="min-w-0 space-y-1.5">
        <dt className="font-medium text-text-secondary">
          Matched preferred skills
        </dt>
        <dd>
          {preferredEvaluated ? (
            <SkillChips skills={matchedPreferred} variant="neutral" />
          ) : (
            <span className="text-xs text-text-secondary">Not evaluated</span>
          )}
        </dd>
      </div>
    </dl>
  );
}

export function MatchedSkillEvidenceList({
  skills,
}: {
  skills: MatchedSkill[];
}) {
  if (skills.length === 0) {
    return (
      <p className="text-xs text-text-secondary">
        No skills matched in this category.
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {skills.map((skill, index) => (
        <li
          key={`${skill.name}-${index}`}
          className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle/70 p-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-text-primary">
              {skill.name}
            </span>
            <Badge variant="neutral">Weight {skill.weight}</Badge>
            <Badge
              variant={
                skill.evidence_type === "direct" ? "success" : "warning"
              }
            >
              {EVIDENCE_TYPE_LABELS[skill.evidence_type]} match
            </Badge>
          </div>
          <p className="mt-1 text-xs text-text-body">
            Matched as{" "}
            <span className="font-medium text-text-body">
              &ldquo;{skill.matched_as}&rdquo;
            </span>
          </p>
          {skill.evidence.length === 0 ? (
            <p className="mt-2 text-xs text-text-secondary">
              No evidence snippets were returned.
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {skill.evidence.map((evidence, evidenceIndex) => (
                <li
                  key={`${evidence.source}-${evidence.location}-${evidenceIndex}`}
                  className="rounded-md border border-border-subtle bg-surface px-3 py-2 text-xs text-text-body"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={
                        evidence.evidence_type === "direct"
                          ? "success"
                          : "warning"
                      }
                    >
                      {EVIDENCE_TYPE_LABELS[evidence.evidence_type]}
                    </Badge>
                    <span className="font-medium text-text-body">
                      {EVIDENCE_SOURCE_LABELS[evidence.source]}
                    </span>
                    <span className="font-mono text-[11px] text-text-secondary">
                      {evidence.location}
                    </span>
                  </div>
                  <p className="mt-1 break-words">
                    Matched text:{" "}
                    <span className="font-medium text-text-body">
                      &ldquo;{evidence.matched_text}&rdquo;
                    </span>
                  </p>
                  {evidence.context ? (
                    <p className="mt-0.5 break-words text-text-secondary">
                      Context: {evidence.context}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

export function MissingSkillEvidenceList({
  skills,
}: {
  skills: MissingSkill[];
}) {
  if (skills.length === 0) {
    return (
      <p className="text-xs text-text-secondary">
        No skills are missing in this category.
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {skills.map((skill, index) => (
        <li
          key={`${skill.name}-${index}`}
          className="rounded-[var(--radius-control)] border border-danger-200 bg-danger-50/60 px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-text-primary">
              {skill.name}
            </span>
            <Badge variant="danger">Weight {skill.weight}</Badge>
          </div>
          <p className="mt-1 text-xs text-text-body">
            {skill.missing_evidence}
          </p>
        </li>
      ))}
    </ul>
  );
}
