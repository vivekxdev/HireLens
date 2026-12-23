import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Badge, buttonVariants, EmptyState, PageHeader } from "@/components/ui";

export function ComingSoonPage({
  eyebrow,
  title,
  description,
  icon,
  emptyTitle,
  emptyDescription,
  actionHref = "/dashboard",
  actionLabel = "Back to Overview",
}: {
  eyebrow: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  emptyTitle: string;
  emptyDescription: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        actions={<Badge variant="warning">Not yet available</Badge>}
      />
      <EmptyState
        icon={icon}
        title={emptyTitle}
        description={emptyDescription}
        action={
          <Link
            href={actionHref}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {actionLabel}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        }
      />
    </div>
  );
}
