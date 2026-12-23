import { Badge } from "@/components/ui";
import { APPLICATION_STATUS_META } from "@/lib/workflow/labels";
import type { ApplicationStatus } from "@/lib/types/api";

export function ApplicationStatusBadge({
  status,
}: {
  status: ApplicationStatus;
}) {
  const meta = APPLICATION_STATUS_META[status];
  return (
    <Badge variant={meta.variant} dot>
      {meta.label}
    </Badge>
  );
}
