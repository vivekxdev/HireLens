"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  JobSkillFormValue,
  SkillRowErrors,
} from "@/lib/jobs/form";

export function SkillsEditor({
  kind,
  label,
  rows,
  rowErrors,
  onChange,
  onAdd,
  onRemove,
  disabled = false,
}: {
  kind: "required" | "preferred";
  label: string;
  rows: JobSkillFormValue[];
  rowErrors?: Record<number, SkillRowErrors>;
  onChange: (index: number, patch: Partial<JobSkillFormValue>) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  disabled?: boolean;
}) {
  const labelLower = label.toLowerCase();
  const singularLabel = label.endsWith("s") ? label.slice(0, -1) : label;
  const singularLower = singularLabel.toLowerCase();

  return (
    <div className="space-y-4">
      {rows.length === 0 ? (
        <p className="rounded-[var(--radius-control)] border border-dashed border-border-strong bg-surface-subtle px-4 py-3 text-sm text-text-secondary">
          No {labelLower} added yet. Add skills to guide candidate matching.
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row, index) => {
            const errors = rowErrors?.[index] ?? {};
            const prefix = `${kind}-skill-${index}`;
            const position = index + 1;
            return (
              <li
                key={index}
                className="rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle p-3"
              >
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5.5rem_auto] sm:items-start">
                  <div className="space-y-1">
                    <Input
                      id={`${prefix}-name`}
                      aria-label={`${singularLabel} ${position} name`}
                      placeholder="Skill name"
                      value={row.name}
                      onChange={(event) =>
                        onChange(index, { name: event.target.value })
                      }
                      hasError={Boolean(errors.name)}
                      aria-describedby={
                        errors.name ? `${prefix}-name-error` : undefined
                      }
                      disabled={disabled}
                    />
                    {errors.name ? (
                      <p
                        id={`${prefix}-name-error`}
                        role="alert"
                        className="text-xs font-medium text-danger-600"
                      >
                        {errors.name}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1">
                    <Input
                      id={`${prefix}-category`}
                      aria-label={`${singularLabel} ${position} category`}
                      placeholder="Category (optional)"
                      value={row.category}
                      onChange={(event) =>
                        onChange(index, { category: event.target.value })
                      }
                      hasError={Boolean(errors.category)}
                      aria-describedby={
                        errors.category
                          ? `${prefix}-category-error`
                          : undefined
                      }
                      disabled={disabled}
                    />
                    {errors.category ? (
                      <p
                        id={`${prefix}-category-error`}
                        role="alert"
                        className="text-xs font-medium text-danger-600"
                      >
                        {errors.category}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1">
                    <Input
                      id={`${prefix}-weight`}
                      aria-label={`${singularLabel} ${position} weight`}
                      type="number"
                      min={1}
                      step={1}
                      placeholder="Weight"
                      value={row.weight}
                      onChange={(event) =>
                        onChange(index, { weight: event.target.value })
                      }
                      hasError={Boolean(errors.weight)}
                      aria-describedby={
                        errors.weight ? `${prefix}-weight-error` : undefined
                      }
                      disabled={disabled}
                    />
                    {errors.weight ? (
                      <p
                        id={`${prefix}-weight-error`}
                        role="alert"
                        className="text-xs font-medium text-danger-600"
                      >
                        {errors.weight}
                      </p>
                    ) : null}
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${singularLower} ${position}`}
                    onClick={() => onRemove(index)}
                    disabled={disabled}
                    className="justify-self-start text-text-secondary hover:bg-danger-50 hover:text-danger-700 sm:justify-self-end"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Button
        type="button"
        variant="outline"
        size="sm"
        leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
        onClick={onAdd}
        disabled={disabled}
      >
        Add {singularLower}
      </Button>
    </div>
  );
}
