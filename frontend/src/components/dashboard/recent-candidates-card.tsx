import Link from "next/link";
import { ArrowRight, FileUp } from "lucide-react";
import {
  Avatar,
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Skeleton,
} from "@/components/ui";
import { EXTRACTION_STATUS_META } from "@/lib/resumes/labels";
import type { CandidateSummary } from "@/lib/types/api";

export function RecentCandidatesCard({
  candidates,
  isLoading,
  error,
  onRetry,
}: {
  candidates: CandidateSummary[];
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <div className="min-w-0">
          <CardTitle>Recent Candidates</CardTitle>
          <CardDescription>
            Newest candidate records added to your organization.
          </CardDescription>
        </div>
        <Link
          href="/candidates"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-600 transition-colors hover:text-brand-700"
        >
          View all candidates
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </CardHeader>

      <CardContent className="p-0">
        {isLoading ? (
          <div className="space-y-3 p-6" aria-busy="true">
            <span role="status" className="sr-only">
              Loading recent candidates...
            </span>
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : error ? (
          <div className="p-5">
            <ErrorState
              title="Could not load recent candidates"
              description={error}
              onRetry={onRetry}
              className="py-8"
            />
          </div>
        ) : candidates.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<FileUp className="h-5 w-5" aria-hidden="true" />}
              title="No candidates yet"
              description="Candidates appear automatically once PDF resumes are uploaded to a job requisition."
              action={
                <Link
                  href="/resumes"
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  Manage Resumes
                </Link>
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-border-subtle/80">
            {candidates.map((candidate) => {
              const statusMeta =
                EXTRACTION_STATUS_META[candidate.extraction_status];
              const displayName =
                candidate.full_name?.trim() || "Unnamed candidate";
              const shownSkills = candidate.skills.slice(0, 3);
              const extraSkills = candidate.skills.length - shownSkills.length;

              return (
                <li key={candidate.id}>
                  <Link
                    href={`/candidates/${candidate.id}`}
                    className="group flex flex-col gap-2.5 px-5 py-3.5 transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[var(--hl-ring-brand)] sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        value={candidate.full_name ?? candidate.email}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-text-primary transition-colors group-hover:text-brand-700">
                          {displayName}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-text-secondary">
                          {candidate.email ?? "Email not extracted"}
                          {candidate.latest_resume?.job_title
                            ? ` · ${candidate.latest_resume.job_title}`
                            : ""}
                        </p>
                        {shownSkills.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {shownSkills.map((skill) => (
                              <Badge key={skill} size="sm" variant="neutral">
                                {skill}
                              </Badge>
                            ))}
                            {extraSkills > 0 ? (
                              <Badge size="sm" variant="neutral">
                                +{extraSkills}
                              </Badge>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                    <div className="shrink-0 pl-10 sm:pl-0">
                      <Badge size="sm" variant={statusMeta.variant} dot>
                        {statusMeta.label}
                      </Badge>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
