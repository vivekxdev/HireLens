import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { setStoredAccessToken } from "@/lib/api/token-storage";

const updateTokenMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    updateToken: updateTokenMock,
  }),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function fillPasswords({
  current = "OldPassword123!",
  next = "NewPassword123!",
  confirm = "NewPassword123!",
}: {
  current?: string;
  next?: string;
  confirm?: string;
} = {}) {
  const user = userEvent.setup();
  if (current) {
    await user.type(screen.getByLabelText(/^current password/i), current);
  }
  if (next) {
    await user.type(screen.getByLabelText(/^new password/i), next);
  }
  if (confirm) {
    await user.type(screen.getByLabelText(/^confirm new password/i), confirm);
  }
}

describe("ChangePasswordForm", () => {
  beforeEach(() => {
    updateTokenMock.mockClear();
  });

  it("validates required fields, password length, and confirmation mismatch before submitting", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<ChangePasswordForm />);

    await user.click(screen.getByRole("button", { name: /^change password$/i }));

    expect(screen.getByText("Current password is required.")).toBeInTheDocument();
    expect(screen.getByText("New password is required.")).toBeInTheDocument();
    expect(screen.getByText("Confirm your new password.")).toBeInTheDocument();
    expect(screen.getByLabelText(/^current password/i)).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();

    await fillPasswords({
      next: "short",
      confirm: "different",
    });
    await user.click(screen.getByRole("button", { name: /^change password$/i }));

    expect(
      screen.getByText("New password must be at least 8 characters.")
    ).toBeInTheDocument();
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(updateTokenMock).not.toHaveBeenCalled();
  });

  it("shows loading state, changes the password, updates the token, clears fields, and refreshes sessions", async () => {
    const user = userEvent.setup();
    setStoredAccessToken("old-token");
    let resolveRequest!: (response: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      })
    );
    const onPasswordChanged = vi.fn();

    render(<ChangePasswordForm onPasswordChanged={onPasswordChanged} />);

    expect(
      screen.getByRole("button", { name: "Show current password" })
    ).toHaveAttribute("aria-controls", "account-current-password");
    expect(
      screen.getByRole("button", { name: "Show new password" })
    ).toHaveAttribute("aria-controls", "account-new-password");
    expect(
      screen.getByRole("button", { name: "Show password confirmation" })
    ).toHaveAttribute("aria-controls", "account-confirm-password");

    await fillPasswords();
    await user.click(screen.getByRole("button", { name: /^change password$/i }));

    const submittingButton = screen.getByRole("button", {
      name: /updating password/i,
    });
    expect(submittingButton).toBeDisabled();
    expect(screen.getByLabelText(/^current password/i)).toBeDisabled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain("/auth/change-password");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      "Bearer old-token"
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      current_password: "OldPassword123!",
      new_password: "NewPassword123!",
    });

    resolveRequest(
      jsonResponse({
        message: "Password changed successfully.",
        access_token: "new-token",
        token_type: "bearer",
      })
    );

    await waitFor(() =>
      expect(updateTokenMock).toHaveBeenCalledWith("new-token")
    );
    expect(onPasswordChanged).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Password changed")).toBeInTheDocument();
    expect(
      screen.getByText("Password changed successfully.")
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^current password/i)).toHaveValue("");
    expect(screen.getByLabelText(/^new password/i)).toHaveValue("");
    expect(screen.getByLabelText(/^confirm new password/i)).toHaveValue("");
    expect(
      screen.getByRole("button", { name: /^change password$/i })
    ).toBeEnabled();
  });

  it("displays server errors, preserves input for retry, and does not update the token", async () => {
    const user = userEvent.setup();
    setStoredAccessToken("old-token");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Current password is incorrect." }, 400)
    );
    const onPasswordChanged = vi.fn();

    render(<ChangePasswordForm onPasswordChanged={onPasswordChanged} />);
    await fillPasswords();
    await user.click(screen.getByRole("button", { name: /^change password$/i }));

    expect(
      await screen.findByText("Current password is incorrect.")
    ).toBeInTheDocument();
    expect(updateTokenMock).not.toHaveBeenCalled();
    expect(onPasswordChanged).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^current password/i)).toHaveValue(
      "OldPassword123!"
    );
    expect(screen.getByLabelText(/^new password/i)).toHaveValue(
      "NewPassword123!"
    );
    expect(
      screen.getByRole("button", { name: /^change password$/i })
    ).toBeEnabled();

    await user.click(
      screen.getByRole("button", { name: "Dismiss notification" })
    );
    expect(
      screen.queryByText("Current password is incorrect.")
    ).not.toBeInTheDocument();
  });
});
