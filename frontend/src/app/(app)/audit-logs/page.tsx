"use client";

import * as React from "react";
import { RefreshCw, ScrollText, ShieldAlert, X } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  PageHeader,
  Pagination,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from "@/components/ui";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { auditLogsApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import type { AuditLogListResponse } from "@/lib/types/api";
import { formatDateTime } from "@/lib/utils";

const DEFAULT_PAGE_SIZE = 20;
const SENSITIVE_KEY_MARKERS = [
  "password",
  "token",
  "secret",
  "otp",
  "code",
  "hash",
  "extracted_text",
  "authorization",
  "cookie",
  "api_key",
];

function formatSafeMetadata(
  metadata: Record<string, unknown> | null | undefined
): string {
  if (!metadata || typeof metadata !== "object") return "—";
  const entries = Object.entries(metadata).filter(([key]) => {
    const lowered = key.toLowerCase();
    return !SENSITIVE_KEY_MARKERS.some((marker) => lowered.includes(marker));
  });
  if (entries.length === 0) return "—";
  return entries
    .map(([key, value]) => {
      if (Array.isArray(value)) return `${key}: ${value.join(", ")}`;
      if (value === null || value === undefined) return `${key}: —`;
      return `${key}: ${String(value)}`;
    })
    .join(" · ");
}

function shortenId(value: string | null): string {
  if (!value) return "—";
  return value.length > 13 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value;
}

export default function AuditLogsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [actionInput, setActionInput] = React.useState("");
  const [entityTypeInput, setEntityTypeInput] = React.useState("");
  const [entityIdInput, setEntityIdInput] = React.useState("");

  const [filters, setFilters] = React.useState({
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    action: "",
    entityType: "",
    entityId: "",
  });

  const [result, setResult] = React.useState<AuditLogListResponse | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [filterError, setFilterError] = React.useState<string | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);

  const loadLogs = React.useCallback(
    async (signal?: AbortSignal) => {
      if (!isAdmin) return;
      setIsLoading(true);
      setError(null);
      try {
        const response = await auditLogsApi.list(
          {
            page: filters.page,
            page_size: filters.pageSize,
            action: filters.action || undefined,
            entity_type: filters.entityType || undefined,
            entity_id: filters.entityId || undefined,
          },
          signal
        );
        if (signal?.aborted) return;
        setResult(response);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (signal?.aborted) return;
        if (err instanceof ApiError && err.isForbidden) {
          setError("Admin privileges are required to view audit logs.");
        } else {
          setError(getReadableErrorMessage(err, "Unable to load audit logs."));
        }
      } finally {
        if (!signal?.aborted) setIsLoading(false);
      }
    },
    [isAdmin, filters]
  );

  React.useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    void loadLogs(controller.signal);
    return () => controller.abort();
  }, [isAdmin, loadLogs, refreshKey]);

  if (user && user.role !== "admin") {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Organization"
          title="Audit Logs"
          description="Read-only record of security and hiring workflow events."
        />
        <EmptyState
          icon={<ShieldAlert className="h-5 w-5" aria-hidden="true" />}
          title="Admin access required"
          description="Only organization admins can inspect audit logs."
        />
      </div>
    );
  }

  function applyFilters(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilterError(null);
    const trimmedEntityId = entityIdInput.trim();
    if (
      trimmedEntityId &&
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        trimmedEntityId
      )
    ) {
      setFilterError("Entity ID must be a valid UUID.");
      return;
    }
    setFilters((prev) => ({
      ...prev,
      page: 1,
      action: actionInput.trim(),
      entityType: entityTypeInput.trim(),
      entityId: trimmedEntityId,
    }));
  }

  function clearFilters() {
    setActionInput("");
    setEntityTypeInput("");
    setEntityIdInput("");
    setFilterError(null);
    setFilters((prev) => ({
      ...prev,
      page: 1,
      action: "",
      entityType: "",
      entityId: "",
    }));
  }

  const hasFilters = Boolean(
    filters.action ||
      filters.entityType ||
      filters.entityId ||
      actionInput.trim() ||
      entityTypeInput.trim() ||
      entityIdInput.trim()
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Organization"
        title="Audit Logs"
        description="Read-only, organization-scoped trail of security, team, job, candidate, resume, and interview events."
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoading}
            onClick={() => setRefreshKey((k) => k + 1)}
            leftIcon={
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            }
          >
            Refresh
          </Button>
        }
      />

      <Card>
        <CardContent className="py-5">
          <form onSubmit={applyFilters} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              <FormField label="Action" htmlFor="audit-filter-action">
                <Input
                  id="audit-filter-action"
                  name="action"
                  type="text"
                  maxLength={80}
                  placeholder="e.g. team.role_updated"
                  value={actionInput}
                  onChange={(e) => setActionInput(e.target.value)}
                />
              </FormField>

              <FormField label="Entity type" htmlFor="audit-filter-entity-type">
                <Input
                  id="audit-filter-entity-type"
                  name="entity_type"
                  type="text"
                  maxLength={50}
                  placeholder="e.g. user, candidate, job"
                  value={entityTypeInput}
                  onChange={(e) => setEntityTypeInput(e.target.value)}
                />
              </FormField>

              <FormField label="Entity ID" htmlFor="audit-filter-entity-id">
                <Input
                  id="audit-filter-entity-id"
                  name="entity_id"
                  type="text"
                  placeholder="UUID"
                  value={entityIdInput}
                  onChange={(e) => {
                    setEntityIdInput(e.target.value);
                    if (filterError) setFilterError(null);
                  }}
                />
              </FormField>
            </div>

            {filterError ? (
              <Alert variant="warning" onDismiss={() => setFilterError(null)}>
                {filterError}
              </Alert>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/70 pt-3">
              <p className="text-xs text-text-secondary" aria-live="polite">
                {isLoading
                  ? "Loading audit logs..."
                  : result
                    ? `${result.total} ${result.total === 1 ? "event" : "events"} recorded`
                    : "Audit logs"}
              </p>
              <div className="flex items-center gap-2">
                {hasFilters ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={clearFilters}
                    leftIcon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
                  >
                    Clear filters
                  </Button>
                ) : null}
                <Button type="submit" size="sm">
                  Apply filters
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {error ? (
        <ErrorState
          title="Unable to load audit logs"
          description={error}
          onRetry={() => setRefreshKey((k) => k + 1)}
        />
      ) : isLoading && !result ? (
        <TableContainer aria-busy="true">
          <div className="space-y-3 p-5">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        </TableContainer>
      ) : !result || result.items.length === 0 ? (
        <EmptyState
          icon={<ScrollText className="h-5 w-5" aria-hidden="true" />}
          title={hasFilters ? "No matching audit events" : "No audit events yet"}
          description={
            hasFilters
              ? "Try adjusting or clearing your filters."
              : "Important workspace actions will appear here automatically."
          }
          action={
            hasFilters ? (
              <Button variant="outline" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <TableContainer>
          <TableScroll>
            <Table aria-label="Audit log events">
              <TableHeader>
                <TableRow interactive={false}>
                  <TableHead className="min-w-[165px] pl-5">Timestamp</TableHead>
                  <TableHead className="min-w-[180px]">Action</TableHead>
                  <TableHead className="min-w-[155px]">Entity</TableHead>
                  <TableHead className="min-w-[125px]">Actor</TableHead>
                  <TableHead className="min-w-[220px] pr-5">Metadata</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="whitespace-nowrap pl-5 text-xs text-text-secondary tabular-nums">
                      {formatDateTime(entry.created_at)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="brand" size="sm">
                        {entry.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-text-body">
                      <span className="font-medium">{entry.entity_type}</span>
                      {entry.entity_id ? (
                        <span
                          className="ml-1.5 font-mono text-[11px] text-text-muted"
                          title={entry.entity_id}
                        >
                          {shortenId(entry.entity_id)}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs text-text-secondary">
                      {entry.actor_user_id ? (
                        <span
                          className="font-mono text-[11px]"
                          title={entry.actor_user_id}
                        >
                          {shortenId(entry.actor_user_id)}
                        </span>
                      ) : (
                        "System / Public"
                      )}
                    </TableCell>
                    <TableCell className="max-w-[340px] truncate pr-5 text-xs text-text-secondary">
                      {formatSafeMetadata(entry.metadata_json)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>

          <Pagination
            page={result.page}
            pageSize={result.page_size}
            total={result.total}
            totalPages={result.total_pages}
            hasNext={result.has_next}
            hasPrevious={result.has_previous}
            itemLabel="events"
            isLoading={isLoading}
            onPageChange={(page) => setFilters((prev) => ({ ...prev, page }))}
            onPageSizeChange={(pageSize) =>
              setFilters((prev) => ({ ...prev, pageSize, page: 1 }))
            }
          />
        </TableContainer>
      )}
    </div>
  );
}
