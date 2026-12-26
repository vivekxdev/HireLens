import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProfilePage from "@/app/(app)/profile/page";
import { authApi } from "@/lib/api/services";
import type { UserRead } from "@/lib/types/api";

const pushMock = vi.fn();
const refreshUserMock = vi.fn().mockResolvedValue(undefined);

const mockUser: UserRead = {
  id: "u1",
  org_id: "o1",
  email: "vivek@acme.example.com",
  first_name: "Vivek",
  role: "admin",
  created_at: "2026-12-01T10:00:00Z",
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    user: mockUser,
    refreshUser: refreshUserMock,
  }),
}));

vi.mock("@/lib/auth/workspace-organization-context", () => ({
  useWorkspaceOrganization: () => ({
    provided: true,
    organizationName: "Acme Org",
    isOrganizationLoading: false,
  }),
}));

vi.mock("@/lib/api/services", () => ({
  authApi: {
    updateProfile: vi.fn(),
  },
}));

function renderWithNav() {
  return render(
    <div>
      <a href="/dashboard">Go Dashboard</a>
      <ProfilePage />
    </div>
  );
}

describe("ProfilePage unsaved changes protection", () => {
  beforeEach(() => {
    pushMock.mockClear();
    refreshUserMock.mockClear();
    vi.mocked(authApi.updateProfile).mockReset();
  });

  it("does not prompt when navigating away with unchanged profile", async () => {
    const user = userEvent.setup();
    renderWithNav();

    expect(screen.getByText("Acme Org")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Go Dashboard" }));
    expect(
      screen.queryByRole("dialog", { name: /discard unsaved changes/i })
    ).not.toBeInTheDocument();
  });

  it("warns on internal link navigation when dirty and supports stay/discard", async () => {
    const user = userEvent.setup();
    renderWithNav();

    const input = screen.getByLabelText(/first name/i);
    await user.clear(input);
    await user.type(input, "Vivek Updated");

    await user.click(screen.getByRole("link", { name: "Go Dashboard" }));
    const dialog = await screen.findByRole("dialog", {
      name: /discard unsaved changes/i,
    });
    await user.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    expect(pushMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("link", { name: "Go Dashboard" }));
    const dialogAgain = await screen.findByRole("dialog", {
      name: /discard unsaved changes/i,
    });
    await user.click(
      within(dialogAgain).getByRole("button", { name: "Discard changes" })
    );
    expect(pushMock).toHaveBeenCalledWith("/dashboard");
  });

  it("allows saving cleanly without warning afterward", async () => {
    vi.mocked(authApi.updateProfile).mockResolvedValueOnce({
      ...mockUser,
      first_name: "Vivek",
    });
    const user = userEvent.setup();
    renderWithNav();

    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() =>
      expect(authApi.updateProfile).toHaveBeenCalledWith({
        first_name: "Vivek",
      })
    );
    expect(await screen.findByText("Profile updated.")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Go Dashboard" }));
    expect(
      screen.queryByRole("dialog", { name: /discard unsaved changes/i })
    ).not.toBeInTheDocument();
  });
});
