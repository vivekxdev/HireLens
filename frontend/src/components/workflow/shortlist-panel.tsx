"use client";

import * as React from "react";
import Link from "next/link";
import { BookmarkMinus, ExternalLink, RefreshCw, Users } from "lucide-react";
import {
  Alert,
  Button,
  buttonVariants,
  Card,
  CardContent,
  ConfirmDialog,
  EmptyState,
  Pagination,
  Skeleton,
  useToast,
} from "@/components/ui";
import { ApplicationStatusBadge } from "@/components/workflow/application-status-badge";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { workflowApi } from "@/lib/api/services";
import { getCandidateProfileHref } from "@/lib/matches/labels";
import type {
  ShortlistCandidateRead,
  ShortlistListResponse,
} from "@/lib/types/api";
import { formatDateTime } from "@/lib/utils";

const PAGE_SIZE = 20;

export function ShortlistPanel({
  jobId,
  refreshSignal = 0,
  onWorkflowChanged,
}: {
  jobId: string;
  refreshSignal?: number;
  onWorkflowChanged?: () => void;
}) {
  const { toast } = useToast();
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<ShortlistListResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [removing, setRemoving] = React.useState<ShortlistCandidateRead | null>(
    null
  );
  const [removeError, setRemoveError] = React.useState<string | null>(null);
  const [isRemoving, setIsRemoving] = React.useState(false);
  const removingRef = React.useRef(false);

  const loadShortlist = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!jobId) {
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setError(null);
      try {
        const response = await workflowApi.listShortlist(
          jobId,
          { page, page_size: PAGE_SIZE },
          signal
        );
        if (signal?.aborted) return;
        setData(response);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        setError(
          getReadableErrorMessage(
            err,
            "Unable to load shortlisted candidates."
          )
        );
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [jobId, page]
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void loadShortlist(controller.signal);
    return () => controller.abort();
  }, [loadShortlist, refreshKey, refreshSignal]);

  async function handleConfirmRemove() {
    if (!removing || removingRef.current) return;
    removingRef.current = true;
    setIsRemoving(true);
    setRemoveError(null);
    try {
      await workflowApi.removeFromShortlist(jobId, removing.candidate_id);
      const name = removing.full_name?.trim() || "Unnamed candidate";
      setRemoving(null);
      toast({
        title: "Removed from shortlist",
        description: `${name} was returned to New status.`,
        variant: "info",
      });
      await loadShortlist();
      onWorkflowChanged?.();
    } catch (err) {
      setRemoveError(
        getReadableErrorMessage(
          err,
          "Unable to remove candidate from shortlist."
        )
      );
    } finally {
      removingRef.current = false;
      setIsRemoving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-text-secondary">
          {data
            ? `${data.total} shortlisted ${data.total === 1 ? "candidate" : "candidates"} (newest first).`
            : "Candidates currently in the Shortlisted stage for this job."}
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setRefreshKey((key) => key + 1)}
          disabled={isLoading}
          leftIcon={
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          }
        >
          Refresh
        </Button>
      </div>

      {error ? (
        <Alert variant="danger" title="Failed to load shortlist">
          <p>{error}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2 bg-surface"
            onClick={() => setRefreshKey((key) => key + 1)}
          >
            Try again
          </Button>
        </Alert>
      ) : isLoading ? (
        <div
          aria-busy="true"
          className="space-y-3 rounded-[var(--radius-card)] border border-border-subtle bg-surface p-5"
        >
          <span role="status" className="sr-only">
            Loading shortlisted candidates...
          </span>
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" aria-hidden="true" />}
          title="No shortlisted candidates yet"
          description="Open a candidate's match explanation or profile to explicitly shortlist them for this job."
        />
      ) : (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <ul className="divide-y divide-border-subtle/80">
              {data.items.map((item) => {
                const name = item.full_name?.trim() || "Unnamed candidate";
                const profileHref = getCandidateProfileHref(item.candidate_id);
                return (
                  <li
                    key={item.application_id}
                    className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-text-primary">
                          {name}
                        </p>
                        <ApplicationStatusBadge status={item.status} />
                      </div>
                      <p className="truncate text-xs text-text-secondary">
                        {item.email ?? "Email not extracted"} · Updated{" "}
                        {formatDateTime(item.updated_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {profileHref ? (
                        <Link
                          href={profileHref}
                          className={buttonVariants({
                            variant: "outline",
                            size: "sm",
                          })}
                        >
                          Profile
                          <ExternalLink
                            className="h-3 w-3 opacity-60"
                            aria-hidden="true"
                          />
                        </Link>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setRemoveError(null);
                          setRemoving(item);
                        }}
                        leftIcon={
                          <BookmarkMinus
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        }
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <Pagination
              page={data.page}
              pageSize={data.page_size}
              total={data.total}
              totalPages={data.total_pages}
              hasNext={data.has_next}
              hasPrevious={data.has_previous}
              itemLabel="shortlisted candidates"
              isLoading={isLoading}
              onPageChange={setPage}
            />
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        title="Remove from shortlist"
        description={
          removing ? (
            <span>
              Remove{" "}
              <strong>
                {removing.full_name?.trim() || "Unnamed candidate"}
              </strong>{" "}
              from this job&apos;s shortlist? Their stage will return to{" "}
              <strong>New</strong>.
            </span>
          ) : null
        }
        confirmLabel="Remove"
        onCancel={() => {
          if (!isRemoving) {
            setRemoving(null);
            setRemoveError(null);
          }
        }}
        onConfirm={() => void handleConfirmRemove()}
        isLoading={isRemoving}
        error={removeError}
      />
    </div>
  );
}
