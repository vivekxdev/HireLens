import Link from "next/link";
import {
  ArrowUpRight,
  BookmarkCheck,
  FileUp,
  Plus,
  Users,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";

const quickActions = [
  {
    title: "Create Job",
    description: "Publish a new requisition with weighted skills",
    href: "/jobs/new",
    icon: Plus,
  },
  {
    title: "View Candidates",
    description: "Search and filter the talent pool",
    href: "/candidates",
    icon: Users,
  },
  {
    title: "Manage Resumes",
    description: "Upload PDFs and track processing status",
    href: "/resumes",
    icon: FileUp,
  },
  {
    title: "View Shortlists",
    description: "Review shortlisted candidates per job",
    href: "/shortlists",
    icon: BookmarkCheck,
  },
];

export function QuickActionsCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Quick actions</CardTitle>
        <CardDescription>Jump directly to core hiring workflows.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
        {quickActions.map(({ title, description, href, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="group flex items-center gap-3 rounded-[var(--radius-control)] border border-border-subtle bg-surface p-3 transition-[border-color,background-color,box-shadow] duration-[var(--hl-duration-fast)] ease-[var(--hl-ease)] hover:border-brand-200 hover:bg-brand-50/40 hover:shadow-[var(--shadow-xs)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100 transition-colors group-hover:bg-brand-600 group-hover:text-white group-hover:ring-brand-600">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-text-primary">
                {title}
              </p>
              <p className="truncate text-xs text-text-secondary">
                {description}
              </p>
            </div>
            <ArrowUpRight
              className="h-4 w-4 shrink-0 text-text-muted transition-colors group-hover:text-brand-600"
              aria-hidden="true"
            />
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}
