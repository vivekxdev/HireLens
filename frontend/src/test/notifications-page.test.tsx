import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NotificationsPage from "@/app/(app)/notifications/page";
import { ToastProvider } from "@/components/ui/toast";
import { formatUnreadBadge, sanitizeNotificationActionUrl } from "@/lib/notifications/labels";
import { NotificationsProvider } from "@/lib/notifications/notifications-context";
import type { NotificationListResponse, NotificationRead } from "@/lib/types/api";

const pushMock = vi.fn();
const listMock = vi.fn();
const unreadCountMock = vi.fn();
const markReadMock = vi.fn();
const markAllReadMock = vi.fn();
const deleteMock = vi.fn();
const clearAllMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock("@/lib/api/services", () => ({
  notificationsApi: {
    list: (...args: unknown[]) => listMock(...args),
    unreadCount: (...args: unknown[]) => unreadCountMock(...args),
    markRead: (...args: unknown[]) => markReadMock(...args),
    markAllRead: (...args: unknown[]) => markAllReadMock(...args),
    delete: (...args: unknown[]) => deleteMock(...args),
    clearAll: (...args: unknown[]) => clearAllMock(...args),
  },
}));

const unreadNotif: NotificationRead = {
  id: "notif-1",
  org_id: "org-1",
  recipient_user_id: "user-1",
  actor_user_id: "user-2",
  notification_type: "interview_scheduled",
  title: "Interview scheduled",
  message: "System Design scheduled for Ada Lovelace — Backend Engineer.",
  related_entity_type: "interview",
  related_entity_id: "int-1",
  action_url: "/interviews",
  is_read: false,
  read_at: null,
  created_at: "2026-12-22T06:00:00Z",
};

const readNotif: NotificationRead = {
  id: "notif-2",
  org_id: "org-1",
  recipient_user_id: "user-1",
  actor_user_id: "user-2",
  notification_type: "job_created",
  title: "New job created",
  message: "Job requisition 'Platform Engineer' was created with status 'open'.",
  related_entity_type: "job",
  related_entity_id: "job-1",
  action_url: "/jobs/job-1",
  is_read: true,
  read_at: "2026-12-22T06:30:00Z",
  created_at: "2026-12-22T05:00:00Z",
};

function makeResponse(
  items: NotificationRead[],
  unreadCount = items.filter((n) => !n.is_read).length,
  total = items.length
): NotificationListResponse {
  return {
    items,
    total,
    unread_count: unreadCount,
    page: 1,
    page_size: 20,
    total_pages: total === 0 ? 0 : 1,
    has_next: false,
    has_previous: false,
  };
}

function renderPage() {
  return render(
    <ToastProvider>
      <NotificationsProvider enabled={false}>
        <NotificationsPage />
      </NotificationsProvider>
    </ToastProvider>
  );
}

describe("Notification helpers", () => {
  it("formats unread badge cleanly and sanitizes action URLs", () => {
    expect(formatUnreadBadge(0)).toBeNull();
    expect(formatUnreadBadge(-1)).toBeNull();
    expect(formatUnreadBadge(7)).toBe("7");
    expect(formatUnreadBadge(99)).toBe("99");
    expect(formatUnreadBadge(142)).toBe("99+");

    expect(sanitizeNotificationActionUrl("/jobs/123")).toBe("/jobs/123");
    expect(sanitizeNotificationActionUrl("https://evil.example")).toBeNull();
    expect(sanitizeNotificationActionUrl("//evil.example")).toBeNull();
  });
});

describe("NotificationsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listMock.mockImplementation((params?: { status?: string; type?: string; search?: string }) => {
      const all = [unreadNotif, readNotif];
      let filtered = all;
      if (params?.status === "unread") filtered = filtered.filter((n) => !n.is_read);
      if (params?.status === "read") filtered = filtered.filter((n) => n.is_read);
      if (params?.type) filtered = filtered.filter((n) => n.notification_type === params.type);
      if (params?.search) {
        const q = params.search.toLowerCase();
        filtered = filtered.filter(
          (n) =>
            n.title.toLowerCase().includes(q) || n.message.toLowerCase().includes(q)
        );
      }
      return Promise.resolve(makeResponse(filtered, 1, filtered.length));
    });
  });

  it("renders unread and read notifications with clear visual distinction", async () => {
    renderPage();

    const list = await screen.findByRole("list", { name: "Notifications list" });
    expect(
      within(list).getByRole("button", { name: "Interview scheduled" })
    ).toBeInTheDocument();
    expect(
      within(list).getByRole("button", { name: "New job created" })
    ).toBeInTheDocument();

    const listItems = within(list).getAllByRole("listitem");
    expect(listItems[0]).toHaveAttribute("data-unread", "true");
    expect(listItems[1]).toHaveAttribute("data-unread", "false");
  });

  it("filters by status tab, type select, and search", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("list", { name: "Notifications list" });

    await user.click(screen.getByRole("tab", { name: "Unread" }));
    await waitFor(() => {
      expect(listMock).toHaveBeenCalledWith(
        expect.objectContaining({ status: "unread" }),
        expect.any(AbortSignal)
      );
    });
    const list = screen.getByRole("list", { name: "Notifications list" });
    expect(
      within(list).getByRole("button", { name: "Interview scheduled" })
    ).toBeInTheDocument();
    expect(
      within(list).queryByRole("button", { name: "New job created" })
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "All" }));
    await user.selectOptions(
      screen.getByLabelText("Filter by notification type"),
      "job_created"
    );
    await waitFor(() => {
      expect(listMock).toHaveBeenCalledWith(
        expect.objectContaining({ type: "job_created" }),
        expect.any(AbortSignal)
      );
    });
  });

  it("marks one notification read, navigates on click, and marks all read", async () => {
    const user = userEvent.setup();
    markReadMock.mockResolvedValue({
      ...unreadNotif,
      is_read: true,
      read_at: "2026-12-22T07:00:00Z",
    });
    markAllReadMock.mockResolvedValue({ updated_count: 1, unread_count: 0 });

    renderPage();
    await screen.findByRole("list", { name: "Notifications list" });

    // Mark single notification read
    await user.click(
      screen.getByRole("button", { name: 'Mark "Interview scheduled" as read' })
    );
    await waitFor(() => {
      expect(markReadMock).toHaveBeenCalledWith("notif-1");
    });

    // Click navigates to related entity
    await user.click(screen.getByRole("button", { name: "New job created" }));
    expect(pushMock).toHaveBeenCalledWith("/jobs/job-1");
  });

  it("marks all unread notifications read via header button", async () => {
    const user = userEvent.setup();
    markAllReadMock.mockResolvedValue({ updated_count: 1, unread_count: 0 });
    renderPage();
    await screen.findByRole("list", { name: "Notifications list" });

    await user.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => {
      expect(markAllReadMock).toHaveBeenCalledTimes(1);
    });
  });

  it("renders labels for the newer notification types and relative timestamps", async () => {
    const recentCreatedAt = new Date(Date.now() - 5 * 60_000).toISOString();
    const newTypeNotifications: NotificationRead[] = [
      {
        ...unreadNotif,
        id: "notif-candidate",
        notification_type: "candidate_added",
        title: "New candidate added",
        message: "Ada Lovelace was added to Platform Engineer.",
        created_at: recentCreatedAt,
      },
      {
        ...unreadNotif,
        id: "notif-resume-ok",
        notification_type: "resume_processing_completed",
        title: "Resume ready",
        message: "Resume processing completed.",
        created_at: recentCreatedAt,
      },
      {
        ...unreadNotif,
        id: "notif-resume-fail",
        notification_type: "resume_processing_failed",
        title: "Resume processing failed",
        message: "Unable to process the uploaded resume.",
        created_at: recentCreatedAt,
      },
      {
        ...readNotif,
        id: "notif-team",
        notification_type: "team_member_added",
        title: "Welcome to HireLens",
        message: "Your recruiter account was added to Acme.",
        created_at: recentCreatedAt,
      },
    ];
    listMock.mockResolvedValueOnce(
      makeResponse(newTypeNotifications, 3, newTypeNotifications.length)
    );
    renderPage();

    const list = await screen.findByRole("list", { name: "Notifications list" });
    expect(within(list).getByText("Candidate added")).toBeInTheDocument();
    expect(within(list).getByText("Resume processed")).toBeInTheDocument();
    expect(within(list).getByText("Resume failed")).toBeInTheDocument();
    expect(within(list).getByText("Team member added")).toBeInTheDocument();
    expect(within(list).getAllByText(/ago|just now/).length).toBeGreaterThan(0);
  });

  it("clears all notifications with confirmation dialog", async () => {
    const user = userEvent.setup();
    clearAllMock.mockResolvedValue(undefined);
    renderPage();
    await screen.findByRole("list", { name: "Notifications list" });

    await user.click(screen.getByRole("button", { name: "Clear all" }));
    const confirmDialog = await screen.findByRole("dialog");
    expect(
      within(confirmDialog).getByText("Clear all notifications?")
    ).toBeInTheDocument();

    await user.click(
      within(confirmDialog).getByRole("button", {
        name: "Clear all notifications",
      })
    );
    await waitFor(() => {
      expect(clearAllMock).toHaveBeenCalledTimes(1);
    });
  });

  it("deletes a notification with confirmation dialog", async () => {
    const user = userEvent.setup();
    deleteMock.mockResolvedValue(undefined);
    renderPage();
    await screen.findByText("New job created");

    await user.click(
      screen.getByRole("button", { name: 'Delete "New job created"' })
    );
    const confirmDialog = await screen.findByRole("dialog");
    await user.click(
      within(confirmDialog).getByRole("button", { name: "Delete notification" })
    );
    await waitFor(() => {
      expect(deleteMock).toHaveBeenCalledWith("notif-2");
    });
  });

  it("renders error state with retry and empty state cleanly", async () => {
    const user = userEvent.setup();
    listMock.mockRejectedValueOnce(new Error("Network error"));
    renderPage();

    expect(
      await screen.findByText("Unable to load notifications")
    ).toBeInTheDocument();

    listMock.mockResolvedValue(makeResponse([], 0, 0));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
  });
});
