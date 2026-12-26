import * as React from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/layout/app-shell";
import {
  buildShellBreadcrumbs,
  isNavItemActive,
  NAV_ITEMS,
} from "@/components/layout/nav-config";
import type { UserRead } from "@/lib/types/api";

const unreadCountMock = vi.fn().mockResolvedValue({ unread_count: 0 });
const accountMock = vi.fn();

vi.mock("@/lib/api/services", () => ({
  authApi: {
    account: (...args: unknown[]) => accountMock(...args),
  },
  notificationsApi: {
    unreadCount: (...args: unknown[]) => unreadCountMock(...args),
  },
}));

let currentPathname = "/dashboard";
let currentSearch = "";
const replaceMock = vi.fn();
const pushMock = vi.fn();
const logoutMock = vi.fn();

const mockAdminUser: UserRead = {
  id: "user-admin-1",
  org_id: "org-1234-5678",
  email: "admin@acme.example.com",
  first_name: "Maya",
  role: "admin",
  created_at: "2026-12-01T10:00:00Z",
};

const mockRecruiterUser: UserRead = {
  ...mockAdminUser,
  id: "user-rec-1",
  email: "recruiter@acme.example.com",
  first_name: "Priya",
  role: "recruiter",
};

let activeUser: UserRead | null = mockAdminUser;
let authStatus: "loading" | "authenticated" | "unauthenticated" = "authenticated";

vi.mock("next/navigation", () => ({
  usePathname: () => currentPathname,
  useSearchParams: () => new URLSearchParams(currentSearch),
  useRouter: () => ({ replace: replaceMock, push: pushMock }),
}));

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    user: activeUser,
    token: activeUser ? "test-token" : null,
    status: authStatus,
    sessionError: null,
    isNetworkSessionError: false,
    login: vi.fn(),
    register: vi.fn(),
    logout: logoutMock,
    refreshUser: vi.fn(),
    clearSessionError: vi.fn(),
  }),
}));

describe("Navigation config and breadcrumbs", () => {
  it("highlights active routes and query-scoped job views correctly", () => {
    const activeJobs = NAV_ITEMS.find((i) => i.id === "active-jobs")!;
    const closedJobs = NAV_ITEMS.find((i) => i.id === "closed-jobs")!;

    expect(isNavItemActive(activeJobs, "/jobs", "status=open")).toBe(true);
    expect(isNavItemActive(closedJobs, "/jobs", "status=open")).toBe(false);
    expect(isNavItemActive(closedJobs, "/jobs", "status=closed")).toBe(true);
    expect(isNavItemActive(activeJobs, "/jobs", "status=closed")).toBe(false);
    expect(isNavItemActive(activeJobs, "/jobs", "")).toBe(true);
    expect(isNavItemActive(activeJobs, "/jobs/job-1/matches", "")).toBe(true);
    expect(isNavItemActive(closedJobs, "/jobs/job-1/matches", "")).toBe(false);
  });

  it("generates accurate breadcrumbs for nested routes", () => {
    expect(buildShellBreadcrumbs("/dashboard")).toEqual([
      { label: "Overview" },
    ]);
    expect(buildShellBreadcrumbs("/jobs", "status=closed")).toEqual([
      { label: "Workspace" },
      { label: "Closed Jobs" },
    ]);
    expect(buildShellBreadcrumbs("/jobs/job-1/matches", "tab=shortlist")).toEqual([
      { label: "Jobs", href: "/jobs?status=open" },
      { label: "Job details", href: "/jobs/job-1" },
      { label: "Shortlisted" },
    ]);
    expect(buildShellBreadcrumbs("/candidates/cand-1")).toEqual([
      { label: "Candidates", href: "/candidates" },
      { label: "Candidate profile" },
    ]);
    expect(buildShellBreadcrumbs("/resumes/res-1")).toEqual([
      { label: "Resume Management", href: "/resumes" },
      { label: "Resume details" },
    ]);
  });
});

describe("AppShell, Sidebar, and Header", () => {
  beforeEach(() => {
    currentPathname = "/dashboard";
    currentSearch = "";
    activeUser = mockAdminUser;
    authStatus = "authenticated";
    replaceMock.mockClear();
    pushMock.mockClear();
    logoutMock.mockClear();
    unreadCountMock.mockReset();
    unreadCountMock.mockResolvedValue({ unread_count: 0 });
    accountMock.mockReset();
    accountMock.mockResolvedValue({
      id: mockAdminUser.id,
      email: mockAdminUser.email,
      role: mockAdminUser.role,
      org_id: mockAdminUser.org_id,
      organization: { id: mockAdminUser.org_id, name: "Acme Recruiting" },
      email_verified: true,
      email_verified_at: "2026-12-01T10:00:00Z",
      created_at: mockAdminUser.created_at,
    });
    window.localStorage.clear();
  });

  it("renders all required sections and links for admins and hides Team Management for recruiters", async () => {
    const { rerender } = render(
      <AppShell>
        <div>Page body</div>
      </AppShell>
    );
    await screen.findByText("Acme Recruiting");

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(within(nav).getByText("Workspace")).toBeInTheDocument();
    expect(within(nav).getByText("Insights & Tools")).toBeInTheDocument();
    expect(within(nav).getByText("Organization")).toBeInTheDocument();
    expect(within(nav).getByText("Account")).toBeInTheDocument();

    expect(within(nav).getByRole("link", { name: /Overview/i })).toHaveAttribute("href", "/dashboard");
    expect(within(nav).getByRole("link", { name: /Active Jobs/i })).toHaveAttribute("href", "/jobs?status=open");
    expect(within(nav).getByRole("link", { name: /Closed Jobs/i })).toHaveAttribute("href", "/jobs?status=closed");
    expect(within(nav).getByRole("link", { name: /Candidates/i })).toHaveAttribute("href", "/candidates");
    expect(within(nav).getByRole("link", { name: /Interviews & Feedback/i })).toHaveAttribute("href", "/interviews");
    expect(within(nav).getByRole("link", { name: /Resume Management/i })).toHaveAttribute("href", "/resumes");
    expect(within(nav).getByRole("link", { name: /Shortlists/i })).toHaveAttribute("href", "/shortlists");
    expect(within(nav).getByRole("link", { name: /Analytics/i })).toHaveAttribute("href", "/analytics");
    expect(within(nav).getByRole("link", { name: /Templates/i })).toHaveAttribute("href", "/templates");
    expect(within(nav).getByRole("link", { name: /Team Management/i })).toHaveAttribute("href", "/settings/team");
    expect(within(nav).getByRole("link", { name: /Account Settings/i })).toHaveAttribute("href", "/settings/account");
    expect(within(nav).getByRole("link", { name: /My Profile/i })).toHaveAttribute("href", "/profile");
    expect(within(nav).getByRole("link", { name: /Notifications/i })).toHaveAttribute("href", "/notifications");
    expect(within(nav).getByRole("link", { name: /Help Center/i })).toHaveAttribute("href", "/help");
    expect(within(nav).getByRole("button", { name: /Sign Out/i })).toBeInTheDocument();
    expect(screen.getByText("Page body")).toBeInTheDocument();

    // Recruiter does not see admin-only Team Management
    activeUser = mockRecruiterUser;
    rerender(
      <AppShell>
        <div>Page body</div>
      </AppShell>
    );
    expect(
      within(screen.getByRole("navigation", { name: "Primary navigation" })).queryByRole(
        "link",
        { name: /Team Management/i }
      )
    ).not.toBeInTheDocument();
    await screen.findByText("Acme Recruiting");
  });

  it("supports collapsing the desktop sidebar and persists state", async () => {
    const user = userEvent.setup();
    render(
      <AppShell>
        <div>Content</div>
      </AppShell>
    );

    const toggle = screen.getByRole("button", { name: "Collapse sidebar" });
    await user.click(toggle);

    expect(
      screen.getByRole("button", { name: "Expand sidebar" })
    ).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem("hirelens.sidebar_collapsed")).toBe("1");
    expect(document.querySelector('aside[data-collapsed="true"]')).toBeTruthy();
  });

  it("opens and closes the mobile drawer with button and Escape", async () => {
    const user = userEvent.setup();
    render(
      <AppShell>
        <div>Content</div>
      </AppShell>
    );

    await user.click(
      screen.getByRole("button", { name: "Open navigation menu" })
    );
    expect(
      screen.getByRole("dialog", { name: "Navigation menu" })
    ).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(
      screen.queryByRole("dialog", { name: "Navigation menu" })
    ).not.toBeInTheDocument();
  });

  it("supports user profile menu, global search routing, and logout from sidebar and header", async () => {
    const user = userEvent.setup();
    render(
      <AppShell>
        <div>Content</div>
      </AppShell>
    );

    // Header global search routes to real /jobs?search=...
    await user.click(
      screen.getByRole("button", { name: "Search jobs or candidates" })
    );
    const searchDialog = await screen.findByRole("dialog");
    await user.type(within(searchDialog).getByLabelText("Search query"), "Python");
    await user.click(within(searchDialog).getByRole("button", { name: "Search jobs" }));
    expect(pushMock).toHaveBeenCalledWith("/jobs?search=Python");

    // Profile menu shows name, email, and member-since date (no Admin label)
    await user.click(screen.getByRole("button", { name: "Account menu" }));
    const menu = screen.getByRole("menu", { name: "Account menu" });
    expect(within(menu).getByText("Maya")).toBeInTheDocument();
    expect(within(menu).getByText(mockAdminUser.email)).toBeInTheDocument();
    expect(within(menu).getByText(/Member since/i)).toBeInTheDocument();
    expect(within(menu).queryByText("Admin")).not.toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "My Profile" })).toHaveAttribute("href", "/profile");
    expect(within(menu).getByRole("menuitem", { name: "Account Settings" })).toHaveAttribute("href", "/settings/account");
    await user.click(within(menu).getByRole("menuitem", { name: "Sign out" }));
    expect(logoutMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith("/login");

    // Sidebar logout button
    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(nav.className).toContain("overflow-y-auto");
    expect(nav.className).toContain("overscroll-contain");
    expect(nav.className).toContain("min-h-0");
    await user.click(within(nav).getByRole("button", { name: /Sign Out/i }));
    expect(logoutMock).toHaveBeenCalledTimes(2);
  });

  it("redirects unauthenticated users via ProtectedRoute", () => {
    activeUser = null;
    authStatus = "unauthenticated";
    currentPathname = "/candidates";

    render(
      <AppShell>
        <div>Protected content</div>
      </AppShell>
    );

    expect(screen.queryByText("Protected content")).not.toBeInTheDocument();
    expect(replaceMock).toHaveBeenCalledWith("/login?next=%2Fcandidates");
  });

  it("displays compact unread notification badge in sidebar and header and hides it at zero", async () => {
    unreadCountMock.mockResolvedValueOnce({ unread_count: 0 });
    const { rerender } = render(
      <AppShell>
        <div>Content</div>
      </AppShell>
    );
    expect(
      screen.queryByTestId("sidebar-notifications-badge")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("header-notifications-badge")
    ).not.toBeInTheDocument();

    unreadCountMock.mockResolvedValueOnce({ unread_count: 142 });
    activeUser = { ...mockAdminUser, id: "user-admin-2" };
    rerender(
      <AppShell>
        <div>Content</div>
      </AppShell>
    );
    // Remount to trigger fresh unread-count effect
    render(
      <AppShell>
        <div>Second mount</div>
      </AppShell>
    );
    expect(
      await screen.findByText("99+", { selector: '[data-testid="sidebar-notifications-badge"]' })
    ).toBeInTheDocument();
    expect(
      await screen.findByText("99+", { selector: '[data-testid="header-notifications-badge"]' })
    ).toBeInTheDocument();
  });

  it("does not break AppShell when unread-count API fails", async () => {
    unreadCountMock.mockRejectedValueOnce(new Error("Offline"));
    render(
      <AppShell>
        <div>Still usable</div>
      </AppShell>
    );
    await screen.findByText("Acme Recruiting");
    expect(screen.getByText("Still usable")).toBeInTheDocument();
    expect(
      screen.queryByTestId("sidebar-notifications-badge")
    ).not.toBeInTheDocument();
  });

  it("shows organization name instead of raw org UUID in sidebar and handles API failure gracefully", async () => {
    const { unmount } = render(
      <AppShell>
        <div>Content</div>
      </AppShell>
    );
    expect(await screen.findByText("Acme Recruiting")).toBeInTheDocument();
    expect(screen.queryByText(mockAdminUser.org_id)).not.toBeInTheDocument();
    unmount();

    accountMock.mockRejectedValueOnce(new Error("Network error"));
    render(
      <AppShell>
        <div>Fallback</div>
      </AppShell>
    );
    expect(
      await screen.findByText("Organization unavailable")
    ).toBeInTheDocument();
    expect(screen.queryByText(mockAdminUser.org_id)).not.toBeInTheDocument();
  });

  it("shows user first name and uppercase avatar initial in sidebar footer without Admin label", async () => {
    const { unmount } = render(
      <AppShell>
        <div>Content</div>
      </AppShell>
    );
    await screen.findByText("Acme Recruiting");
    const sidebar = document.querySelector("aside");
    expect(sidebar).not.toBeNull();
    expect(within(sidebar as HTMLElement).getByText("Maya")).toBeInTheDocument();
    expect(within(sidebar as HTMLElement).getByText("M")).toBeInTheDocument();
    expect(within(sidebar as HTMLElement).queryByText("Admin")).not.toBeInTheDocument();
    expect(within(sidebar as HTMLElement).queryByText(mockAdminUser.email)).not.toBeInTheDocument();

    const header = document.querySelector("header");
    expect(header).not.toBeNull();
    expect(within(header as HTMLElement).getByText("Maya")).toBeInTheDocument();
    expect(within(header as HTMLElement).getByText("M")).toBeInTheDocument();
    expect(within(header as HTMLElement).queryByText("Admin")).not.toBeInTheDocument();
    expect(within(header as HTMLElement).queryByText(mockAdminUser.email)).not.toBeInTheDocument();
    unmount();

    activeUser = { ...mockAdminUser, first_name: null };
    render(
      <AppShell>
        <div>No name</div>
      </AppShell>
    );
    await screen.findByText("Acme Recruiting");
    const fallbackSidebar = document.querySelector("aside");
    expect(within(fallbackSidebar as HTMLElement).getByTitle("Account")).toBeInTheDocument();
    expect(within(fallbackSidebar as HTMLElement).getByText("U")).toBeInTheDocument();
    expect(within(fallbackSidebar as HTMLElement).queryByText("Admin")).not.toBeInTheDocument();
    expect(within(fallbackSidebar as HTMLElement).queryByText(/undefined|null/i)).not.toBeInTheDocument();
  });

  it("provides a skip-to-main-content link, locks mobile drawer scroll/focus, and supports account menu keyboard nav", async () => {
    const user = userEvent.setup();
    render(
      <AppShell>
        <div>Main area</div>
      </AppShell>
    );
    await screen.findByText("Acme Recruiting");

    const skipLink = screen.getByRole("link", { name: "Skip to main content" });
    expect(skipLink).toHaveAttribute("href", "#main-content");
    expect(document.getElementById("main-content")).toBeInTheDocument();

    // Mobile drawer focus move, body scroll lock, and Escape focus restore
    const openMenuBtn = screen.getByRole("button", {
      name: "Open navigation menu",
    });
    await user.click(openMenuBtn);
    const closeMenuBtn = screen.getByRole("button", {
      name: "Close navigation menu",
    });
    expect(closeMenuBtn).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");
    await user.keyboard("{Escape}");
    expect(document.body.style.overflow).toBe("");
    expect(openMenuBtn).toHaveFocus();

    // Account menu initial focus, ArrowDown nav, Escape close + focus restore
    const accountBtn = screen.getByRole("button", { name: "Account menu" });
    await user.click(accountBtn);
    const menuItems = screen.getAllByRole("menuitem");
    expect(menuItems[0]).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(menuItems[1]).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu", { name: "Account menu" })).not.toBeInTheDocument();
    expect(accountBtn).toHaveFocus();
  });
});
