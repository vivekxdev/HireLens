"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  ExternalLink,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { NotificationIcon } from "@/components/notifications/notification-icon";
import {
  Badge,
  Button,
  Card,
  CardContent,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  StatCard,
  useToast,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { notificationsApi } from "@/lib/api/services";
import {
  NOTIFICATION_TYPE_BADGE_VARIANT,
  NOTIFICATION_TYPE_LABELS,
  NOTIFICATION_TYPE_OPTIONS,
  sanitizeNotificationActionUrl,
} from "@/lib/notifications/labels";
import { useNotifications } from "@/lib/notifications/notifications-context";
import type {
  NotificationListResponse,
  NotificationRead,
  NotificationReadFilter,
  NotificationType,
} from "@/lib/types/api";
import { cn, formatDateTime, formatRelativeTime } from "@/lib/utils";

const STATUS_TABS: Array<{ id: NotificationReadFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "read", label: "Read" },
];

export default function NotificationsPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { setUnreadCount } = useNotifications();

  const [statusFilter, setStatusFilter] =
    React.useState<NotificationReadFilter>("all");
  const [typeFilter, setTypeFilter] = React.useState<NotificationType | "">(
    ""
  );
  const [searchInput, setSearchInput] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const pageSize = 20;

  const [data, setData] = React.useState<NotificationListResponse | null>(null);
  const [totalAll, setTotalAll] = React.useState<number | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshTick, setRefreshTick] = React.useState(0);

  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [isMarkingAll, setIsMarkingAll] = React.useState(false);
  const [deletingNotification, setDeletingNotification] =
    React.useState<NotificationRead | null>(null);
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [clearAllOpen, setClearAllOpen] = React.useState(false);
  const [isClearingAll, setIsClearingAll] = React.useState(false);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchInput.trim();
      setDebouncedSearch((prev) => {
        if (prev !== next) setPage(1);
        return next;
      });
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  React.useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    notificationsApi
      .list(
        {
          page,
          page_size: pageSize,
          status: statusFilter,
          type: typeFilter || undefined,
          search: debouncedSearch || undefined,
        },
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(res);
        setUnreadCount(Math.max(0, res.unread_count));
        if (statusFilter === "all" && !typeFilter && !debouncedSearch) {
          setTotalAll(res.total);
        }
        setIsLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(
          getReadableErrorMessage(
            err,
            "Unable to load notifications. Please try again."
          )
        );
        setIsLoading(false);
      });

    return () => controller.abort();
  }, [statusFilter, typeFilter, debouncedSearch, page, refreshTick, setUnreadCount]);

  function triggerRefresh() {
    setRefreshTick((prev) => prev + 1);
  }

  async function handleMarkRead(notification: NotificationRead) {
    if (notification.is_read || busyId) return;
    setBusyId(notification.id);
    try {
      const updated = await notificationsApi.markRead(notification.id);
      const nextUnread = data ? Math.max(0, data.unread_count - 1) : 0;
      setUnreadCount(nextUnread);
      setData((prev) => {
        if (!prev) return prev;
        const nextItems =
          statusFilter === "unread"
            ? prev.items.filter((item) => item.id !== notification.id)
            : prev.items.map((item) =>
                item.id === notification.id ? updated : item
              );
        return {
          ...prev,
          items: nextItems,
          unread_count: Math.max(0, prev.unread_count - 1),
          total:
            statusFilter === "unread"
              ? Math.max(0, prev.total - 1)
              : prev.total,
        };
      });
    } catch (err) {
      toast({
        variant: "danger",
        title: "Could not mark notification as read",
        description: getReadableErrorMessage(err, "Please try again."),
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    if (isMarkingAll || (data?.unread_count ?? 0) === 0) return;
    setIsMarkingAll(true);
    try {
      const res = await notificationsApi.markAllRead();
      setUnreadCount(res.unread_count);
      toast({
        variant: "success",
        title: "All notifications marked read",
        description:
          res.updated_count === 1
            ? "Marked 1 notification as read."
            : `Marked ${res.updated_count} notifications as read.`,
      });
      triggerRefresh();
    } catch (err) {
      toast({
        variant: "danger",
        title: "Could not mark all as read",
        description: getReadableErrorMessage(err, "Please try again."),
      });
    } finally {
      setIsMarkingAll(false);
    }
  }

  async function handleOpenNotification(notification: NotificationRead) {
    const safeUrl = sanitizeNotificationActionUrl(notification.action_url);
    if (!notification.is_read) {
      try {
        await notificationsApi.markRead(notification.id);
        setUnreadCount((prev) => Math.max(0, prev - 1));
      } catch {
        // Still allow navigation even if marking read fails transiently.
      }
    }
    if (safeUrl) {
      router.push(safeUrl);
    } else if (!notification.is_read) {
      triggerRefresh();
    }
  }

  async function handleConfirmDelete() {
    if (!deletingNotification || isDeleting) return;
    const target = deletingNotification;
    setIsDeleting(true);
    try {
      await notificationsApi.delete(target.id);
      toast({
        variant: "success",
        title: "Notification deleted",
        description: "Removed from your inbox.",
      });
      setDeletingNotification(null);
      if (!target.is_read) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
      if (data && data.items.length === 1 && page > 1) {
        setPage((prev) => prev - 1);
      } else {
        triggerRefresh();
      }
    } catch (err) {
      toast({
        variant: "danger",
        title: "Could not delete notification",
        description: getReadableErrorMessage(err, "Please try again."),
      });
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleConfirmClearAll() {
    if (isClearingAll) return;
    setIsClearingAll(true);
    try {
      await notificationsApi.clearAll();
      setUnreadCount(0);
      setTotalAll(0);
      setClearAllOpen(false);
      toast({
        variant: "success",
        title: "Notifications cleared",
        description: "All notifications were removed from your inbox.",
      });
      if (page > 1) {
        setPage(1);
      } else {
        triggerRefresh();
      }
    } catch (err) {
      toast({
        variant: "danger",
        title: "Could not clear notifications",
        description: getReadableErrorMessage(err, "Please try again."),
      });
    } finally {
      setIsClearingAll(false);
    }
  }

  const items = data?.items ?? [];
  const unreadCount = data?.unread_count ?? 0;
  const totalShown = data?.total ?? 0;
  const hasFilters = Boolean(
    statusFilter !== "all" || typeFilter || debouncedSearch
  );
  const totalInbox = totalAll ?? (data && !hasFilters ? data.total : 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Organization"
        title="Notifications"
        description="In-app alerts for interview updates, candidate workflow transitions, and job changes."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={triggerRefresh}
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            >
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleMarkAllRead()}
              isLoading={isMarkingAll}
              disabled={unreadCount === 0 || isLoading}
              leftIcon={<CheckCheck className="h-4 w-4" aria-hidden="true" />}
            >
              Mark all read
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setClearAllOpen(true)}
              disabled={isLoading || totalInbox === 0}
              className="text-danger-600 hover:border-danger-200 hover:bg-danger-50 hover:text-danger-700"
              leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
            >
              Clear all
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Unread"
          value={data ? unreadCount : "—"}
          subtext="Awaiting review"
          icon={<BellRing className="h-4 w-4" aria-hidden="true" />}
          isLoading={isLoading && !data}
        />
        <StatCard
          label="Total inbox"
          value={totalAll ?? (data && !hasFilters ? data.total : "—")}
          subtext="All in-app notifications"
          icon={<Bell className="h-4 w-4" aria-hidden="true" />}
          isLoading={isLoading && !data}
        />
        <StatCard
          label="Matching current filter"
          value={data ? totalShown : "—"}
          subtext={
            hasFilters ? "Filtered notification count" : "Showing all items"
          }
          icon={<Check className="h-4 w-4" aria-hidden="true" />}
          isLoading={isLoading && !data}
        />
      </div>

      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="tablist"
              aria-label="Notification status filter"
              className="inline-flex flex-wrap gap-1 rounded-[var(--radius-control)] border border-border-subtle bg-canvas p-1"
            >
              {STATUS_TABS.map((tab) => {
                const isActive = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setStatusFilter(tab.id);
                      setPage(1);
                    }}
                    className={cn(
                      "rounded-[calc(var(--radius-control)-2px)] px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
                      isActive
                        ? "bg-surface text-brand-700 shadow-xs"
                        : "text-text-secondary hover:text-text-primary"
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="w-full sm:w-52">
                <Select
                  id="notification-type-filter"
                  name="notification_type"
                  aria-label="Filter by notification type"
                  value={typeFilter}
                  onChange={(event) => {
                    setTypeFilter(event.target.value as NotificationType | "");
                    setPage(1);
                  }}
                >
                  <option value="">All event types</option>
                  {NOTIFICATION_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
                  aria-hidden="true"
                />
                <Input
                  id="notification-search"
                  name="notification_search"
                  aria-label="Search notifications"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search notifications..."
                  className="pl-9 pr-8"
                />
                {searchInput ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedSearch("");
                      setPage(1);
                    }}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-text-muted hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          {error ? (
            <ErrorState
              title="Unable to load notifications"
              description={error}
              onRetry={triggerRefresh}
            />
          ) : isLoading ? (
            <div className="space-y-3" aria-label="Loading notifications">
              {[0, 1, 2, 3].map((row) => (
                <Skeleton key={row} className="h-20 w-full" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-5 w-5" aria-hidden="true" />}
              title={
                hasFilters
                  ? "No matching notifications"
                  : "You're all caught up"
              }
              description={
                hasFilters
                  ? "Try clearing filters or switching between All, Unread, and Read."
                  : "In-app notifications appear here when teammates update jobs, schedule interviews, or move candidates."
              }
              action={
                hasFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setStatusFilter("all");
                      setTypeFilter("");
                      setSearchInput("");
                      setDebouncedSearch("");
                      setPage(1);
                    }}
                  >
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <ul
                role="list"
                aria-label="Notifications list"
                className="divide-y divide-border-subtle overflow-hidden rounded-[var(--radius-card)] border border-border-subtle"
              >
                {items.map((notification) => {
                  const safeUrl = sanitizeNotificationActionUrl(
                    notification.action_url
                  );
                  const isUnread = !notification.is_read;
                  return (
                    <li
                      key={notification.id}
                      data-unread={isUnread ? "true" : "false"}
                      className={cn(
                        "flex flex-col gap-3 p-4 transition-colors sm:flex-row sm:items-start sm:justify-between",
                        isUnread
                          ? "border-l-[3px] border-l-brand-600 bg-brand-50/40"
                          : "bg-surface hover:bg-surface-subtle"
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div
                          className={cn(
                            "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] ring-1 ring-inset",
                            isUnread
                              ? "bg-brand-50 text-brand-700 ring-brand-200"
                              : "bg-surface-subtle text-text-secondary ring-border-subtle"
                          )}
                        >
                          <NotificationIcon
                            type={notification.notification_type}
                          />
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {isUnread ? (
                              <span
                                aria-label="Unread"
                                className="h-2 w-2 shrink-0 rounded-full bg-brand-600"
                              />
                            ) : null}
                            {safeUrl ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleOpenNotification(notification)
                                }
                                className={cn(
                                  "inline-flex items-center gap-1 text-left text-sm hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 rounded",
                                  isUnread
                                    ? "font-semibold text-text-primary"
                                    : "font-medium text-text-body"
                                )}
                              >
                                <span>{notification.title}</span>
                                <ExternalLink
                                  className="h-3.5 w-3.5 shrink-0 text-text-muted"
                                  aria-hidden="true"
                                />
                              </button>
                            ) : (
                              <p
                                className={cn(
                                  "text-sm",
                                  isUnread
                                    ? "font-semibold text-text-primary"
                                    : "font-medium text-text-body"
                                )}
                              >
                                {notification.title}
                              </p>
                            )}
                            <Badge
                              size="sm"
                              variant={
                                NOTIFICATION_TYPE_BADGE_VARIANT[
                                  notification.notification_type
                                ]
                              }
                            >
                              {
                                NOTIFICATION_TYPE_LABELS[
                                  notification.notification_type
                                ]
                              }
                            </Badge>
                          </div>

                          <p className="text-sm text-text-secondary">
                            {notification.message}
                          </p>

                          <p className="text-xs text-text-muted">
                            <span
                              title={formatDateTime(notification.created_at)}
                            >
                              {formatRelativeTime(notification.created_at)}
                            </span>
                            {notification.read_at ? (
                              <>
                                {" · "}
                                <span
                                  title={formatDateTime(notification.read_at)}
                                >
                                  Read{" "}
                                  {formatRelativeTime(notification.read_at)}
                                </span>
                              </>
                            ) : null}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1 self-end sm:self-start">
                        {isUnread ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={`Mark "${notification.title}" as read`}
                            disabled={busyId === notification.id}
                            onClick={() => void handleMarkRead(notification)}
                            leftIcon={
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            }
                          >
                            Mark read
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete "${notification.title}"`}
                          className="text-danger-600 hover:bg-danger-50 hover:text-danger-700"
                          onClick={() => setDeletingNotification(notification)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {data && data.total_pages > 1 ? (
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  total={totalShown}
                  totalPages={data.total_pages}
                  hasNext={data.has_next}
                  hasPrevious={data.has_previous}
                  onPageChange={setPage}
                />
              ) : (
                <p className="text-xs text-text-muted">
                  Showing {items.length} of {totalShown} notification
                  {totalShown === 1 ? "" : "s"}
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(deletingNotification)}
        title="Delete notification?"
        description={
          deletingNotification
            ? `This removes "${deletingNotification.title}" from your notification inbox.`
            : ""
        }
        confirmLabel="Delete notification"
        variant="danger"
        isLoading={isDeleting}
        onCancel={() => {
          if (!isDeleting) setDeletingNotification(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
      />

      <ConfirmDialog
        open={clearAllOpen}
        title="Clear all notifications?"
        description="This permanently removes every notification from your inbox. This action cannot be undone."
        confirmLabel="Clear all notifications"
        variant="danger"
        isLoading={isClearingAll}
        onCancel={() => {
          if (!isClearingAll) setClearAllOpen(false);
        }}
        onConfirm={() => void handleConfirmClearAll()}
      />
    </div>
  );
}
