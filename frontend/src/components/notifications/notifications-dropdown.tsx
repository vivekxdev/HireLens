"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, Check, CheckCheck, ChevronRight, RefreshCw } from "lucide-react";
import { NotificationIcon } from "@/components/notifications/notification-icon";
import { Badge, Button, Skeleton, Tooltip } from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { notificationsApi } from "@/lib/api/services";
import {
  NOTIFICATION_TYPE_BADGE_VARIANT,
  NOTIFICATION_TYPE_LABELS,
  formatUnreadBadge,
  sanitizeNotificationActionUrl,
} from "@/lib/notifications/labels";
import { useNotifications } from "@/lib/notifications/notifications-context";
import type { NotificationRead } from "@/lib/types/api";
import { cn, formatRelativeTime } from "@/lib/utils";

const RECENT_PAGE_SIZE = 6;

export function NotificationsDropdown() {
  const pathname = usePathname();
  const router = useRouter();
  const { unreadCount, setUnreadCount } = useNotifications();

  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<NotificationRead[]>([]);
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [isMarkingAll, setIsMarkingAll] = React.useState(false);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const requestIdRef = React.useRef(0);
  const panelId = React.useId();

  const unreadBadge = formatUnreadBadge(unreadCount);
  const triggerLabel = unreadBadge
    ? `Notifications (${unreadBadge} unread)`
    : "Notifications";

  const loadRecent = React.useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const response = await notificationsApi.list({
        page: 1,
        page_size: RECENT_PAGE_SIZE,
        status: "all",
      });
      if (requestId !== requestIdRef.current) return;
      setItems(response.items);
      setUnreadCount(Math.max(0, response.unread_count));
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setError(
        getReadableErrorMessage(
          err,
          "Unable to load notifications. Please try again."
        )
      );
    } finally {
      if (requestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [setUnreadCount]);

  React.useEffect(() => {
    if (!open) return;
    void loadRecent();
    return () => {
      requestIdRef.current += 1;
    };
  }, [open, loadRecent]);

  React.useEffect(() => {
    setOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    if (!open) return;

    function handleClickOutside(event: MouseEvent | TouchEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function handleToggle() {
    if (open) {
      setOpen(false);
      return;
    }
    setActionError(null);
    setOpen(true);
  }

  async function handleMarkRead(notification: NotificationRead) {
    if (notification.is_read || busyId || isMarkingAll) return;
    setBusyId(notification.id);
    setActionError(null);
    try {
      const updated = await notificationsApi.markRead(notification.id);
      setItems((prev) =>
        prev.map((item) => (item.id === notification.id ? updated : item))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      setActionError(
        getReadableErrorMessage(
          err,
          "Could not mark notification as read. Please try again."
        )
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    if (isMarkingAll || unreadCount === 0) return;
    setIsMarkingAll(true);
    setActionError(null);
    try {
      const response = await notificationsApi.markAllRead();
      const readAt = new Date().toISOString();
      setItems((prev) =>
        prev.map((item) =>
          item.is_read ? item : { ...item, is_read: true, read_at: readAt }
        )
      );
      setUnreadCount(Math.max(0, response.unread_count));
    } catch (err) {
      setActionError(
        getReadableErrorMessage(
          err,
          "Could not mark all notifications as read. Please try again."
        )
      );
    } finally {
      setIsMarkingAll(false);
    }
  }

  async function handleOpenNotification(notification: NotificationRead) {
    if (busyId === notification.id) return;
    const safeUrl = sanitizeNotificationActionUrl(notification.action_url);
    if (!notification.is_read) {
      setBusyId(notification.id);
      setActionError(null);
      try {
        const updated = await notificationsApi.markRead(notification.id);
        setItems((prev) =>
          prev.map((item) =>
            item.id === notification.id ? updated : item
          )
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      } catch (err) {
        if (!safeUrl) {
          setActionError(
            getReadableErrorMessage(
              err,
              "Could not mark notification as read. Please try again."
            )
          );
        }
      } finally {
        setBusyId(null);
      }
    }
    if (safeUrl) {
      setOpen(false);
      router.push(safeUrl);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <Tooltip side="bottom" content={triggerLabel} disabled={open}>
        <button
          ref={triggerRef}
          type="button"
          onClick={handleToggle}
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          className="relative inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--radius-control)] text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unreadBadge ? (
            <span
              data-testid="header-notifications-badge"
              aria-hidden="true"
              className="absolute -right-0.5 -top-0.5 inline-flex min-w-[16px] items-center justify-center rounded-full bg-brand-600 px-1 text-[9px] font-semibold leading-4 text-white tabular-nums ring-2 ring-surface"
            >
              {unreadBadge}
            </span>
          ) : null}
        </button>
      </Tooltip>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Recent notifications"
          className="absolute right-0 top-full z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] origin-top-right overflow-hidden rounded-[var(--radius-dialog)] border border-border-subtle bg-surface shadow-[var(--shadow-popover)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border-subtle/80 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-text-primary">
                Notifications
              </p>
              <p className="mt-0.5 text-xs text-text-secondary">
                {unreadCount > 0
                  ? `${unreadCount} unread notification${
                      unreadCount === 1 ? "" : "s"
                    }`
                  : "You're all caught up"}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void handleMarkAllRead()}
              isLoading={isMarkingAll}
              disabled={
                unreadCount === 0 ||
                isLoading ||
                isMarkingAll ||
                Boolean(error)
              }
              leftIcon={
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              }
            >
              Mark all read
            </Button>
          </div>

          {actionError ? (
            <p
              role="alert"
              className="border-b border-danger-100 bg-danger-50 px-4 py-2 text-xs text-danger-700"
            >
              {actionError}
            </p>
          ) : null}

          <div className="max-h-[min(26rem,70vh)] overflow-y-auto">
            {error ? (
              <div className="px-4 py-6 text-center">
                <p className="text-sm font-medium text-text-primary">
                  Could not load notifications
                </p>
                <p className="mt-1 text-xs text-text-secondary">{error}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={() => void loadRecent()}
                  leftIcon={
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                >
                  Try again
                </Button>
              </div>
            ) : isLoading ? (
              <div
                role="status"
                aria-label="Loading notifications"
                className="space-y-3 p-4"
              >
                {[0, 1, 2].map((row) => (
                  <div key={row} className="flex items-start gap-3">
                    <Skeleton className="h-8 w-8 shrink-0" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-2/3" />
                      <Skeleton className="h-3 w-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center px-4 py-8 text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-muted text-text-secondary">
                  <Bell className="h-4 w-4" aria-hidden="true" />
                </span>
                <p className="mt-2 text-sm font-medium text-text-primary">
                  No notifications yet
                </p>
                <p className="mt-1 max-w-xs text-xs text-text-secondary">
                  Updates about jobs, candidates, interviews, resumes, and team
                  changes will appear here.
                </p>
              </div>
            ) : (
              <ul
                role="list"
                aria-label="Recent notifications list"
                className="divide-y divide-border-subtle"
              >
                {items.map((notification) => {
                  const isUnread = !notification.is_read;
                  return (
                    <li
                      key={notification.id}
                      data-unread={isUnread ? "true" : "false"}
                      className={cn(
                        "flex items-start gap-2 px-3 py-2 transition-colors",
                        isUnread
                          ? "bg-brand-50/40"
                          : "hover:bg-surface-subtle"
                      )}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          void handleOpenNotification(notification)
                        }
                        aria-label={notification.title}
                        disabled={busyId === notification.id}
                        className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 rounded-[var(--radius-control)] px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-wait disabled:opacity-60"
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] ring-1 ring-inset",
                            isUnread
                              ? "bg-brand-50 text-brand-700 ring-brand-200"
                              : "bg-surface-subtle text-text-secondary ring-border-subtle"
                          )}
                        >
                          <NotificationIcon
                            type={notification.notification_type}
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            {isUnread ? (
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600"
                              />
                            ) : null}
                            <span
                              className={cn(
                                "truncate text-sm",
                                isUnread
                                  ? "font-semibold text-text-primary"
                                  : "font-medium text-text-body"
                              )}
                            >
                              {notification.title}
                            </span>
                          </span>
                          <span className="mt-0.5 line-clamp-2 block text-xs text-text-secondary">
                            {notification.message}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5">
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
                            <span className="text-[11px] text-text-muted">
                              {formatRelativeTime(notification.created_at)}
                            </span>
                          </span>
                        </span>
                      </button>
                      {isUnread ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={`Mark "${notification.title}" as read`}
                          disabled={busyId === notification.id}
                          onClick={() => void handleMarkRead(notification)}
                          className="mt-1 h-7 w-7 shrink-0 px-0"
                          leftIcon={
                            <Check
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          }
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="border-t border-border-subtle/80 p-2">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium text-brand-700 transition-colors duration-[var(--hl-duration-fast)] hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              View all notifications
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
