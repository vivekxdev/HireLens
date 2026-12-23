import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationsDropdown } from "@/components/notifications/notifications-dropdown";
import { NotificationsProvider } from "@/lib/notifications/notifications-context";
import type {
  NotificationListResponse,
  NotificationRead,
} from "@/lib/types/api";

const pushMock = vi.fn();
const listMock = vi.fn();
const unreadCountMock = vi.fn();
const markReadMock = vi.fn();
const markAllReadMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: pushMock }),
}));

vi.mock("@/lib/api/services", () => ({
  notificationsApi: {
    list: (...args: unknown[]) => listMock(...args),
    unreadCount: (...args: unknown[]) => unreadCountMock(...args),
    markRead: (...args: unknown[]) => markReadMock(...args),
    markAllRead: (...args: unknown[]) => markAllReadMock(...args),
  },
}));

const recentUnread: NotificationRead = {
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
  created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
};

const recentRead: NotificationRead = {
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
  read_at: new Date(Date.now() - 60_000).toISOString(),
  created_at: new Date(Date.now() - 10 * 60_000).toISOString(),
};

function makeResponse(
  items: NotificationRead[],
  unreadCount = items.filter((n) => !n.is_read).length
): NotificationListResponse {
  return {
    items,
    total: items.length,
    unread_count: unreadCount,
    page: 1,
    page_size: 6,
    total_pages: items.length === 0 ? 0 : 1,
    has_next: false,
    has_previous: false,
  };
}

function renderDropdown() {
  return render(
    <>
      <NotificationsProvider>
        <NotificationsDropdown />
      </NotificationsProvider>
      <div>Outside content</div>
    </>
  );
}

describe("NotificationsDropdown", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    unreadCountMock.mockResolvedValue({ unread_count: 1 });
    listMock.mockResolvedValue(makeResponse([recentUnread, recentRead], 1));
    markReadMock.mockImplementation(async (id: string) => ({
      ...recentUnread,
      id,
      is_read: true,
      read_at: new Date().toISOString(),
    }));
    markAllReadMock.mockResolvedValue({ updated_count: 1, unread_count: 0 });
  });

  it("shows the unread badge and opens a recent notifications dropdown", async () => {
    const user = userEvent.setup();
    renderDropdown();

    const trigger = await screen.findByRole("button", {
      name: "Notifications (1 unread)",
    });
    expect(screen.getByTestId("header-notifications-badge")).toHaveTextContent(
      "1"
    );

    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", {
      name: "Recent notifications",
    });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(listMock).toHaveBeenCalledWith({
      page: 1,
      page_size: 6,
      status: "all",
    });

    const list = await within(dialog).findByRole("list", {
      name: "Recent notifications list",
    });
    expect(
      within(list).getByRole("button", { name: "Interview scheduled" })
    ).toBeInTheDocument();
    expect(
      within(list).getByRole("button", { name: "New job created" })
    ).toBeInTheDocument();
    expect(within(list).getByText("5m ago")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: /View all notifications/ })
    ).toHaveAttribute("href", "/notifications");

    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("dialog", { name: "Recent notifications" })
    ).not.toBeInTheDocument();

    await user.click(trigger);
    await screen.findByRole("dialog", { name: "Recent notifications" });
    await user.click(screen.getByText("Outside content"));
    expect(
      screen.queryByRole("dialog", { name: "Recent notifications" })
    ).not.toBeInTheDocument();
  });

  it("handles loading errors with retry and shows the empty state", async () => {
    const user = userEvent.setup();
    listMock.mockRejectedValueOnce(new Error("Network error"));
    renderDropdown();

    await user.click(
      await screen.findByRole("button", { name: "Notifications (1 unread)" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Recent notifications",
    });
    expect(
      await within(dialog).findByText("Could not load notifications")
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Network error")).toBeInTheDocument();

    listMock.mockResolvedValueOnce(makeResponse([], 0));
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    expect(
      await within(dialog).findByText("No notifications yet")
    ).toBeInTheDocument();
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it("marks one notification read and keeps the dropdown open", async () => {
    const user = userEvent.setup();
    renderDropdown();

    await user.click(
      await screen.findByRole("button", { name: "Notifications (1 unread)" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Recent notifications",
    });
    const list = await within(dialog).findByRole("list", {
      name: "Recent notifications list",
    });

    await user.click(
      within(list).getByRole("button", {
        name: 'Mark "Interview scheduled" as read',
      })
    );
    await waitFor(() => {
      expect(markReadMock).toHaveBeenCalledWith("notif-1");
    });
    await waitFor(() => {
      expect(
        screen.queryByTestId("header-notifications-badge")
      ).not.toBeInTheDocument();
    });
    expect(
      within(list)
        .getAllByRole("listitem")[0]
        .getAttribute("data-unread")
    ).toBe("false");
    expect(
      screen.getByRole("dialog", { name: "Recent notifications" })
    ).toBeInTheDocument();
  });

  it("marks all notifications read", async () => {
    const user = userEvent.setup();
    unreadCountMock.mockResolvedValue({ unread_count: 2 });
    listMock.mockResolvedValue(
      makeResponse(
        [
          recentUnread,
          {
            ...recentUnread,
            id: "notif-3",
            notification_type: "candidate_added",
            title: "Candidate added",
          },
        ],
        2
      )
    );
    markAllReadMock.mockResolvedValue({ updated_count: 2, unread_count: 0 });
    renderDropdown();

    await user.click(
      await screen.findByRole("button", { name: "Notifications (2 unread)" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Recent notifications",
    });
    const list = await within(dialog).findByRole("list", {
      name: "Recent notifications list",
    });

    await user.click(
      within(dialog).getByRole("button", { name: "Mark all read" })
    );
    await waitFor(() => {
      expect(markAllReadMock).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(
        screen.queryByTestId("header-notifications-badge")
      ).not.toBeInTheDocument();
    });
    for (const item of within(list).getAllByRole("listitem")) {
      expect(item).toHaveAttribute("data-unread", "false");
    }
  });

  it("navigates to safe action URLs and does not navigate to unsafe URLs", async () => {
    const user = userEvent.setup();
    renderDropdown();

    await user.click(
      await screen.findByRole("button", { name: "Notifications (1 unread)" })
    );
    let dialog = await screen.findByRole("dialog", {
      name: "Recent notifications",
    });
    await user.click(
      await within(dialog).findByRole("button", { name: "Interview scheduled" })
    );
    await waitFor(() => {
      expect(markReadMock).toHaveBeenCalledWith("notif-1");
      expect(pushMock).toHaveBeenCalledWith("/interviews");
    });
    expect(
      screen.queryByRole("dialog", { name: "Recent notifications" })
    ).not.toBeInTheDocument();

    pushMock.mockClear();
    listMock.mockResolvedValue(
      makeResponse(
        [
          {
            ...recentUnread,
            id: "notif-unsafe",
            title: "Suspicious notification",
            action_url: "https://evil.example",
          },
        ],
        1
      )
    );
    await user.click(
      screen.getByRole("button", { name: /^Notifications/ })
    );
    dialog = await screen.findByRole("dialog", {
      name: "Recent notifications",
    });
    await user.click(
      await within(dialog).findByRole("button", {
        name: "Suspicious notification",
      })
    );
    await waitFor(() => {
      expect(markReadMock).toHaveBeenCalledWith("notif-unsafe");
    });
    expect(pushMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "Recent notifications" })
    ).toBeInTheDocument();
  });
});
