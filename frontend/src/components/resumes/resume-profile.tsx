import * as React from "react";
import {
  Award,
  Briefcase,
  FileText,
  FolderKanban,
  GraduationCap,
  Layers,
  Sparkles,
  Trophy,
} from "lucide-react";
import { Badge } from "@/components/ui";
import type { ResumeProfile } from "@/lib/types/api";

function Section({
  title,
  icon,
  count,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-[var(--radius-card)] border border-border-subtle bg-surface-subtle/50 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle/70 pb-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
            {icon}
          </span>
          <h3 className="text-sm font-semibold tracking-[-0.01em] text-text-primary">
            {title}
          </h3>
        </div>
        {typeof count === "number" ? (
          <Badge size="sm" variant="neutral">
            {count}
          </Badge>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function TextList({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-text-body">
      {items.map((item, index) => (
        <li key={`${item}-${index}`}>{item}</li>
      ))}
    </ul>
  );
}

function ChipList({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item, index) => (
        <Badge key={`${item}-${index}`} size="sm" variant="neutral">
          {item}
        </Badge>
      ))}
    </div>
  );
}

export function ResumeProfileView({ profile }: { profile: ResumeProfile }) {
  const summary = profile.professional_summary;
  const hasSummary = Boolean(
    summary.summary ||
      summary.primary_technical_domain ||
      summary.career_highlights.length > 0
  );
  const additional = profile.additional_information;
  const additionalGroups: Array<{ label: string; items: string[] }> = [
    { label: "Tools", items: additional.tools },
    { label: "Frameworks", items: additional.frameworks },
    { label: "Platforms", items: additional.platforms },
    { label: "Languages", items: additional.languages },
    { label: "Other", items: additional.other },
  ].filter((group) => group.items.length > 0);

  return (
    <div className="space-y-4">
      <Section
        title="Professional summary"
        icon={<FileText className="h-3.5 w-3.5" aria-hidden="true" />}
      >
        {hasSummary ? (
          <div className="space-y-3">
            {summary.summary ? (
              <p className="text-sm leading-relaxed text-text-body">
                {summary.summary}
              </p>
            ) : null}
            {summary.primary_technical_domain ? (
              <p className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
                Primary technical domain
                <Badge variant="brand">
                  {summary.primary_technical_domain}
                </Badge>
              </p>
            ) : null}
            <TextList items={summary.career_highlights} />
          </div>
        ) : (
          <p className="text-sm text-text-secondary">
            No professional summary extracted.
          </p>
        )}
      </Section>

      <Section
        title="Skills"
        icon={<Sparkles className="h-3.5 w-3.5" aria-hidden="true" />}
        count={profile.skills.length}
      >
        {profile.skills.length === 0 ? (
          <p className="text-sm text-text-secondary">No skills extracted.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {profile.skills.map((skill, index) => (
              <li
                key={`${skill.name}-${index}`}
                className="inline-flex flex-wrap items-center gap-1.5 rounded-[var(--radius-control)] border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-text-body shadow-[var(--shadow-xs)]"
              >
                <span className="font-medium text-text-primary">
                  {skill.name}
                </span>
                {skill.category ? (
                  <span className="text-text-muted">· {skill.category}</span>
                ) : null}
                {skill.proficiency ? (
                  <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold text-text-secondary ring-1 ring-inset ring-border-subtle">
                    {skill.proficiency}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Work experience"
        icon={<Briefcase className="h-3.5 w-3.5" aria-hidden="true" />}
        count={profile.work_experience.length}
      >
        {profile.work_experience.length === 0 ? (
          <p className="text-sm text-text-secondary">
            No work experience extracted.
          </p>
        ) : (
          <ul className="space-y-3">
            {profile.work_experience.map((experience, index) => {
              const dateRange = [
                experience.start_date,
                experience.end_date,
              ]
                .filter(Boolean)
                .join(" – ");
              const details = [
                experience.employment_type,
                dateRange || null,
              ].filter(Boolean);
              return (
                <li
                  key={`${experience.company_name ?? "role"}-${index}`}
                  className="space-y-2.5 rounded-[var(--radius-control)] border border-border-subtle bg-surface p-4 shadow-[var(--shadow-xs)]"
                >
                  <div>
                    <h4 className="text-sm font-semibold text-text-primary">
                      {experience.job_title ?? "Role not specified"}
                    </h4>
                    <p className="mt-0.5 text-xs text-text-secondary">
                      {[experience.company_name, ...details]
                        .filter(Boolean)
                        .join(" · ") || "Company details not extracted"}
                    </p>
                  </div>
                  <TextList items={experience.responsibilities} />
                  <TextList items={experience.achievements} />
                  <ChipList items={experience.technologies} />
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section
        title="Education"
        icon={<GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />}
        count={profile.education.length}
      >
        {profile.education.length === 0 ? (
          <p className="text-sm text-text-secondary">No education extracted.</p>
        ) : (
          <ul className="space-y-3">
            {profile.education.map((education, index) => (
              <li
                key={`${education.institution ?? "education"}-${index}`}
                className="space-y-2 rounded-[var(--radius-control)] border border-border-subtle bg-surface p-4 shadow-[var(--shadow-xs)]"
              >
                <div>
                  <h4 className="text-sm font-semibold text-text-primary">
                    {[education.degree, education.field_of_study]
                      .filter(Boolean)
                      .join(" · ") || "Education not specified"}
                  </h4>
                  <p className="mt-0.5 text-xs text-text-secondary">
                    {[education.institution, education.graduation_year]
                      .filter(Boolean)
                      .join(" · ") || "Institution details not extracted"}
                  </p>
                </div>
                <TextList items={education.relevant_information} />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="Certifications"
        icon={<Award className="h-3.5 w-3.5" aria-hidden="true" />}
        count={profile.certifications.length}
      >
        {profile.certifications.length === 0 ? (
          <p className="text-sm text-text-secondary">
            No certifications extracted.
          </p>
        ) : (
          <ul className="space-y-2">
            {profile.certifications.map((certification, index) => (
              <li
                key={`${certification.name ?? "certification"}-${index}`}
                className="rounded-[var(--radius-control)] border border-border-subtle bg-surface px-4 py-3 shadow-[var(--shadow-xs)]"
              >
                <p className="text-sm font-semibold text-text-primary">
                  {certification.name ?? "Certification not specified"}
                </p>
                {certification.issuer || certification.issue_date ? (
                  <p className="mt-0.5 text-xs text-text-secondary">
                    {[certification.issuer, certification.issue_date]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {profile.projects.length > 0 ? (
        <Section
          title="Projects"
          icon={<FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />}
          count={profile.projects.length}
        >
          <ul className="space-y-3">
            {profile.projects.map((project, index) => (
              <li
                key={`${project.name ?? "project"}-${index}`}
                className="space-y-2 rounded-[var(--radius-control)] border border-border-subtle bg-surface p-4 shadow-[var(--shadow-xs)]"
              >
                <div>
                  <h4 className="text-sm font-semibold text-text-primary">
                    {project.name ?? "Project not specified"}
                  </h4>
                  {project.description ? (
                    <p className="mt-0.5 text-sm leading-relaxed text-text-body">
                      {project.description}
                    </p>
                  ) : null}
                </div>
                <TextList items={project.contributions} />
                <TextList items={project.achievements} />
                <ChipList items={project.technologies} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {profile.achievements.length > 0 ? (
        <Section
          title="Achievements"
          icon={<Trophy className="h-3.5 w-3.5" aria-hidden="true" />}
          count={profile.achievements.length}
        >
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-text-body">
            {profile.achievements.map((achievement, index) => (
              <li key={`${achievement.description}-${index}`}>
                {achievement.description}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {additionalGroups.length > 0 ? (
        <Section
          title="Additional information"
          icon={<Layers className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          <div className="space-y-3">
            {additionalGroups.map((group) => (
              <div key={group.label} className="space-y-1.5">
                <p className="text-xs font-medium text-text-secondary">
                  {group.label}
                </p>
                <ChipList items={group.items} />
              </div>
            ))}
          </div>
        </Section>
      ) : null}
    </div>
  );
}
