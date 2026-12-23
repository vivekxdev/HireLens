import { Badge } from "@/components/ui";
import { MATCH_STATUS_META } from "@/lib/jobs/labels";
import type { MatchStatus } from "@/lib/types/api";

export function MatchStatusBadge({ status }: { status: MatchStatus }) {
  const meta = MATCH_STATUS_META[status];
  return (
    <Badge variant={meta.variant} dot>
      {meta.label}
    </Badge>
  );
}
