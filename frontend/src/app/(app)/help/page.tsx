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
      "Create roles with required and preferred skills, experience ranges, education requirements, and certifications. Archived roles are removed from active and closed lists.",
    href: "/jobs?status=open",
  },
  {
    icon: FileUp,
    title: "Uploading & parsing resumes",
    description:
      "Upload PDF resumes for any job with automatic duplicate checks and live status tracking. Structured profile extraction runs in the background.",
    href: "/resumes",
  },
  {
    icon: Scale,
    title: "Explainable matching",
    description:
      "Review weighted match scores, direct vs. inferred skill evidence, and side-by-side comparisons. Scores support your judgment — no candidate is automatically rejected.",
    href: "/jobs?status=open",
  },
  {
    icon: BookmarkCheck,
    title: "Shortlists & recruiter workflow",
    description:
      "Shortlist candidates, move them through interview stages, record hiring decisions with optional notes, and review the complete decision history.",
    href: "/shortlists",
  },
  {
    icon: Users,
    title: "Searching candidates",
    description:
      "Filter candidates by name, email, skill, job, or extraction status, or press Search in the header to jump straight to matching jobs or candidates.",
    href: "/candidates",
  },
];

export default function HelpPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Organization"
        title="Help Center"
        description="Quick guides for managing jobs, resumes, matching, and hiring decisions."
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
