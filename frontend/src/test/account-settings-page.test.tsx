import * as React from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AccountSettingsPage from "@/app/(app)/settings/account/page";
import { ApiError } from "@/lib/api/errors";
import { authApi } from "@/lib/api/services";
import type {
  AccountRead,
  ChangePasswordResponse,
  MessageResponse,
  UserSessionRead,
} from "@/lib/types/api";
import { formatDateTime } from "@/lib/utils";

const replaceMock = vi.fn();
const logoutMock = vi.fn();
const updateTokenMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn() }),
}));

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    logout: logoutMock,
    updateToken: updateTokenMock,
  }),
}));

vi.mock("@/lib/api/services", () => ({
  authApi: {
    account: vi.fn(),
    sessions: vi.fn(),
    revokeSession: vi.fn(),
    logout: vi.fn(),
    logoutAll: vi.fn(),
    changePassword: vi.fn(),
  },
}));

const accountMock = vi.mocked(authApi.account);
const sessionsMock = vi.mocked(authApi.sessions);
const revokeSessionMock = vi.mocked(authApi.revokeSession);
const logoutAllMock = vi.mocked(authApi.logoutAll);
const changePasswordMock = vi.mocked(authApi.changePassword);

const account: AccountRead = {
  id: "user-11111111-1111-1111-1111-111111111111",
  org_id: "org-22222222-2222-2222-2222-222222222222",
  email: "admin@acme.example.com",
  role: "admin",
  organization: {
    id: "org-22222222-2222-2222-2222-222222222222",
    name: "Acme Corp",
  },
  email_verified: true,
  email_verified_at: "2026-12-01T12:15:00Z",
  created_at: "2026-12-01T10:00:00Z",
};

const sessions: UserSessionRead[] = [
  {
    id: "session-current",
    created_at: "2026-12-20T10:00:00Z",
    last_used_at: "2026-12-22T09:30:00Z",
    expires_at: "2026-12-27T10:00:00Z",
    is_current: true,
  },
  {
    id: "session-other",
    created_at: "2026-12-19T08:00:00Z",
    last_used_at: null,
    expires_at: "2026-12-26T08:00:00Z",
    is_current: false,
  },
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function waitForSessionsList() {
  return screen.findByRole("list", { name: "Active sessions" });
}

describe("AccountSettingsPage", () => {
  beforeEach(() => {
    replaceMock.mockClear();
    logoutMock.mockClear();
    updateTokenMock.mockClear();
    accountMock.mockReset();
    sessionsMock.mockReset();
    revokeSessionMock.mockReset();
    logoutAllMock.mockReset();
    changePasswordMock.mockReset();
    accountMock.mockResolvedValue(account);
    sessionsMock.mockResolvedValue(sessions);
    revokeSessionMock.mockResolvedValue(undefined);
    logoutAllMock.mockResolvedValue({
      message: "Signed out of all sessions.",
    });
  });

  it("shows loading states, then renders account details, active sessions, and the password form", async () => {
    const accountRequest = deferred<AccountRead>();
    const sessionsRequest = deferred<UserSessionRead[]>();
    accountMock.mockReturnValueOnce(accountRequest.promise);
    sessionsMock.mockReturnValueOnce(sessionsRequest.promise);

    render(<AccountSettingsPage />);

    expect(
      screen.getByRole("status", { name: "Loading account details" })
    ).toHaveTextContent("Loading account details...");
    expect(
      screen.getByRole("status", { name: "Loading active sessions" })
    ).toHaveTextContent("Loading active sessions...");

    await act(async () => {
      accountRequest.resolve(account);
      sessionsRequest.resolve(sessions);
    });

    expect(
      screen.getByRole("heading", { name: "Account Settings", level: 1 })
    ).toBeInTheDocument();
    expect(screen.getByText("Account information")).toBeInTheDocument();
    expect(screen.getByText(account.email)).toBeInTheDocument();
    expect(screen.getByText("Acme Corp")).toBeInTheDocument();
    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.getByText(account.id)).toBeInTheDocument();
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(
      screen.getByText(formatDateTime(account.email_verified_at))
    ).toBeInTheDocument();
    expect(
      screen.getByText(formatDateTime(account.created_at))
    ).toBeInTheDocument();

    expect(
      screen.getByRole("heading", { name: "Change password", level: 3 })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^current password/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^new password/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/^confirm new password/i)
    ).toBeInTheDocument();

    const list = await waitForSessionsList();
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("This session")).toBeInTheDocument();
    expect(within(list).getByText("Current session")).toBeInTheDocument();
    expect(within(list).getByText("Active session")).toBeInTheDocument();
    expect(within(list).getByText(/session-current/)).toBeInTheDocument();
    expect(within(list).getByText(/session-other/)).toBeInTheDocument();
    expect(within(list).getByText("Active session").closest("li")).toHaveTextContent(
      `Created ${formatDateTime(sessions[1].created_at)}`
    );
    expect(within(list).getByText("Active session").closest("li")).toHaveTextContent(
      "Last active —"
    );
    expect(
      within(list).getByRole("button", { name: "Revoke current session" })
    ).toBeInTheDocument();
    expect(
      within(list).getByRole("button", {
        name: "Revoke session session-other",
      })
    ).toBeInTheDocument();
  });

  it("shows retryable errors for account details and sessions without blocking the rest of the page", async () => {
    const user = userEvent.setup();
    accountMock.mockRejectedValueOnce(new Error("Account service offline"));
    sessionsMock.mockRejectedValueOnce(new Error("Sessions service offline"));

    render(<AccountSettingsPage />);

    expect(await screen.findByText("Unable to load account")).toBeInTheDocument();
    expect(screen.getByText("Account service offline")).toBeInTheDocument();
    expect(screen.getByText("Unable to load sessions")).toBeInTheDocument();
    expect(screen.getByText("Sessions service offline")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Change password", level: 3 })
    ).toBeInTheDocument();

    const retryButtons = screen.getAllByRole("button", { name: "Try again" });
    expect(retryButtons).toHaveLength(2);

    await user.click(retryButtons[0]);
    expect(await screen.findByText(account.email)).toBeInTheDocument();
    expect(screen.queryByText("Account service offline")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitForSessionsList();
    expect(
      screen.queryByText("Sessions service offline")
    ).not.toBeInTheDocument();
    expect(accountMock).toHaveBeenCalledTimes(2);
    expect(sessionsMock).toHaveBeenCalledTimes(2);
  });

  it("requires confirmation before revoking another session, shows loading, and removes it after success", async () => {
    const user = userEvent.setup();
    const revokeRequest = deferred<void>();
    revokeSessionMock.mockReturnValueOnce(revokeRequest.promise);

    render(<AccountSettingsPage />);
    await waitForSessionsList();

    const revokeOtherButton = screen.getByRole("button", {
      name: "Revoke session session-other",
    });
    await user.click(revokeOtherButton);

    let dialog = screen.getByRole("dialog", { name: "Revoke session?" });
    expect(
      within(dialog).getByText(/immediately sign out the selected session/i)
    ).toBeInTheDocument();
    expect(revokeSessionMock).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("dialog", { name: "Revoke session?" })
    ).not.toBeInTheDocument();
    expect(revokeSessionMock).not.toHaveBeenCalled();

    await user.click(revokeOtherButton);
    dialog = screen.getByRole("dialog", { name: "Revoke session?" });
    await user.click(
      within(dialog).getByRole("button", { name: "Revoke session" })
    );

    await waitFor(() =>
      expect(revokeSessionMock).toHaveBeenCalledWith("session-other")
    );
    expect(
      within(dialog).getByRole("button", { name: "Revoke session" })
    ).toBeDisabled();
    expect(
      within(dialog).getByRole("button", { name: "Cancel" })
    ).toBeDisabled();

    await act(async () => {
      revokeRequest.resolve();
    });

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Revoke session?" })
      ).not.toBeInTheDocument()
    );
    const list = screen.getByRole("list", { name: "Active sessions" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText(/session-other/)).not.toBeInTheDocument();
    expect(screen.getByText("Session revoked")).toBeInTheDocument();
    expect(
      screen.getByText("Session revoked. That device has been signed out.")
    ).toBeInTheDocument();
    expect(logoutMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("shows revoke errors inside the confirmation dialog and leaves sessions unchanged", async () => {
    const user = userEvent.setup();
    revokeSessionMock.mockRejectedValueOnce(new Error("Session not found"));

    render(<AccountSettingsPage />);
    await waitForSessionsList();

    await user.click(
      screen.getByRole("button", { name: "Revoke session session-other" })
    );
    const dialog = screen.getByRole("dialog", { name: "Revoke session?" });
    await user.click(
      within(dialog).getByRole("button", { name: "Revoke session" })
    );

    await waitFor(() =>
      expect(
        within(dialog).getByText("Session not found")
      ).toBeInTheDocument()
    );
    expect(within(dialog).getByText("Action failed")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Revoke session" })
    ).toBeEnabled();
    expect(
      within(screen.getByRole("list", { name: "Active sessions" })).getAllByRole(
        "listitem"
      )
    ).toHaveLength(2);

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(logoutMock).not.toHaveBeenCalled();
  });

  it("signs out locally and redirects to login when the current session is revoked", async () => {
    const user = userEvent.setup();

    render(<AccountSettingsPage />);
    await waitForSessionsList();

    await user.click(
      screen.getByRole("button", { name: "Revoke current session" })
    );
    const dialog = screen.getByRole("dialog", {
      name: "Sign out this session?",
    });
    expect(
      within(dialog).getByText(/revoking it will sign you out immediately/i)
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Sign out" }));

    await waitFor(() =>
      expect(logoutMock).toHaveBeenCalledWith({ revokeServer: false })
    );
    expect(replaceMock).toHaveBeenCalledWith("/login");
    expect(revokeSessionMock).toHaveBeenCalledWith("session-current");
    expect(logoutMock).toHaveBeenCalledTimes(1);
  });

  it("requires confirmation, shows loading, and redirects after signing out of all sessions", async () => {
    const user = userEvent.setup();
    const logoutAllRequest = deferred<MessageResponse>();
    logoutAllMock.mockReturnValueOnce(logoutAllRequest.promise);

    render(<AccountSettingsPage />);
    await waitForSessionsList();

    const signOutAllButton = screen.getByRole("button", {
      name: "Sign out all",
    });
    await user.click(signOutAllButton);

    let dialog = screen.getByRole("dialog", {
      name: "Sign out of all sessions?",
    });
    expect(logoutAllMock).not.toHaveBeenCalled();
    expect(logoutMock).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("dialog", { name: "Sign out of all sessions?" })
    ).not.toBeInTheDocument();
    expect(logoutAllMock).not.toHaveBeenCalled();

    await user.click(signOutAllButton);
    dialog = screen.getByRole("dialog", {
      name: "Sign out of all sessions?",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Sign out all sessions" })
    );

    await waitFor(() => expect(logoutAllMock).toHaveBeenCalledTimes(1));
    expect(
      within(dialog).getByRole("button", { name: "Sign out all sessions" })
    ).toBeDisabled();

    await act(async () => {
      logoutAllRequest.resolve({ message: "Signed out of all sessions." });
    });

    await waitFor(() =>
      expect(logoutMock).toHaveBeenCalledWith({ revokeServer: false })
    );
    expect(replaceMock).toHaveBeenCalledWith("/login");
    expect(logoutMock).toHaveBeenCalledTimes(1);
  });

  it("shows logout-all errors inside the confirmation dialog and keeps the user signed in", async () => {
    const user = userEvent.setup();
    logoutAllMock.mockRejectedValueOnce(
      new ApiError("Logout service unavailable", 503)
    );

    render(<AccountSettingsPage />);
    await waitForSessionsList();

    await user.click(screen.getByRole("button", { name: "Sign out all" }));
    const dialog = screen.getByRole("dialog", {
      name: "Sign out of all sessions?",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Sign out all sessions" })
    );

    expect(
      await within(dialog).findByText("Logout service unavailable")
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Action failed")).toBeInTheDocument();
    expect(logoutMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(
      within(dialog).getByRole("button", { name: "Sign out all sessions" })
    ).toBeEnabled();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("dialog", { name: "Sign out of all sessions?" })
    ).not.toBeInTheDocument();
  });

  it("renders an empty state when there are no tracked sessions and refreshes the list on demand", async () => {
    const user = userEvent.setup();
    sessionsMock.mockResolvedValueOnce([]);

    render(<AccountSettingsPage />);

    expect(await screen.findByText("No active sessions")).toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "Active sessions" })
    ).not.toBeInTheDocument();
    expect(screen.getByText(account.email)).toBeInTheDocument();

    sessionsMock.mockResolvedValueOnce([sessions[0]]);
    await user.click(screen.getByRole("button", { name: "Refresh" }));

    await waitFor(() => expect(sessionsMock).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      const list = screen.getByRole("list", { name: "Active sessions" });
      expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    });
    expect(screen.queryByText("No active sessions")).not.toBeInTheDocument();
  });

  it("replaces the token and reloads sessions after a successful password change", async () => {
    const user = userEvent.setup();
    const response: ChangePasswordResponse = {
      message: "Password changed successfully.",
      access_token: "new-token",
      token_type: "bearer",
    };
    changePasswordMock.mockResolvedValueOnce(response);
    sessionsMock.mockResolvedValueOnce(sessions).mockResolvedValueOnce([
      sessions[0],
    ]);

    render(<AccountSettingsPage />);
    const initialList = await waitForSessionsList();
    expect(within(initialList).getAllByRole("listitem")).toHaveLength(2);

    await user.type(
      screen.getByLabelText(/^current password/i),
      "OldPassword123!"
    );
    await user.type(screen.getByLabelText(/^new password/i), "NewPassword123!");
    await user.type(
      screen.getByLabelText(/^confirm new password/i),
      "NewPassword123!"
    );
    await user.click(screen.getByRole("button", { name: /^change password$/i }));

    await waitFor(() =>
      expect(updateTokenMock).toHaveBeenCalledWith("new-token")
    );
    expect(changePasswordMock).toHaveBeenCalledWith({
      current_password: "OldPassword123!",
      new_password: "NewPassword123!",
    });
    expect(screen.getByText("Password changed")).toBeInTheDocument();

    await waitFor(() => expect(sessionsMock).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      const list = screen.getByRole("list", { name: "Active sessions" });
      expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    });
    expect(screen.queryByText(/session-other/)).not.toBeInTheDocument();
  });
});
