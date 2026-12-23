import type { Metadata } from "next";
import Link from "next/link";
import {
  BookmarkCheck,
  Briefcase,
  FileUp,
  Scale,
  Users,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  PageHeader,
} from "@/components/ui";

export const metadata: Metadata = {
  title: "Help Center",
};

const guides = [
  {
    icon: Briefcase,
    title: "Managing jobs",
    description:
      "Create requisitions with required/preferred skills, experience ranges, education minimums, and certifications under Active Jobs. Soft-archived jobs are hidden by the API.",
    href: "/jobs?status=open",
  },
  {
    icon: FileUp,
    title: "Uploading & parsing resumes",
    description:
      "Upload PDF resumes per job (with automatic duplicate rejection and background processing status tracking). PII-redacted structured extraction runs automatically when configured.",
    href: "/resumes",
  },
  {
    icon: Scale,
    title: "Explainable matching",
    description:
      "View weighted signal scores, direct vs. inferred skill evidence, and side-by-side candidate comparisons. Match scores are decision support only — no candidates are auto-rejected.",
    href: "/jobs?status=open",
  },
  {
    icon: BookmarkCheck,
    title: "Shortlists & recruiter workflow",
    description:
      "Explicitly shortlist candidates, advance stages, record terminal hiring decisions with optional notes, and audit the immutable transition history timeline.",
    href: "/shortlists",
  },
  {
    icon: Users,
    title: "Searching candidates",
    description:
      "Filter the organization talent pool by name, email, skill, job, or extraction status, or use the header Search button to jump directly to matching results.",
    href: "/candidates",
  },
];

export default function HelpPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Organization"
        title="Help Center"
        description="Quick reference for the currently implemented HireLens recruiting workflows."
      />

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {guides.map(({ icon: Icon, title, description, href }) => (
          <Link
            key={title}
            href={href}
            className="block rounded-[var(--radius-card)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
          >
            <Card interactive className="h-full">
              <CardHeader>
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <CardTitle className="text-sm">{title}</CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <CardDescription className="text-xs leading-relaxed">
                  {description}
                </CardDescription>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
