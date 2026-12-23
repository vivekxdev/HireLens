import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { getStoredAccessToken } from "@/lib/api/token-storage";

const replaceMock = vi.fn();
let currentSearch = "";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const RESET_MESSAGE =
  "Password reset successfully. You can now sign in with your new password.";

async function fillRequiredFields(
  {
    email = "owner@acme.example.com",
    code = "123456",
    newPassword = "NewPassword123!",
    confirmPassword = "NewPassword123!",
  }: {
    email?: string;
    code?: string;
    newPassword?: string;
    confirmPassword?: string;
  } = {}
) {
  const emailInput = screen.getByLabelText(/work email/i);
  await userEvent.clear(emailInput);
  if (email) await userEvent.type(emailInput, email);
  if (code) await userEvent.type(screen.getByLabelText(/reset code/i), code);
  if (newPassword) {
    await userEvent.type(screen.getByLabelText(/^new password/i), newPassword);
  }
  if (confirmPassword) {
    await userEvent.type(
      screen.getByLabelText(/confirm new password/i),
      confirmPassword
    );
  }
}

describe("ResetPasswordForm", () => {
  beforeEach(() => {
    replaceMock.mockClear();
    currentSearch = "";
  });

  it("prefills the email address and links back to sign in while preserving a safe next path", () => {
    currentSearch =
      "email=Owner%40Acme.Example.com&next=%2Fjobs%3Ftab%3Dactive";

    const { unmount } = render(<ResetPasswordForm />);

    expect(screen.getByLabelText(/work email/i)).toHaveValue(
      "Owner@Acme.Example.com"
    );
    expect(
      screen.getByRole("link", { name: /back to sign in/i })
    ).toHaveAttribute("href", "/login?next=%2Fjobs%3Ftab%3Dactive");

    unmount();
    currentSearch =
      "email=owner%40acme.example.com&next=https%3A%2F%2Fevil.example%2Fphish";

    render(<ResetPasswordForm />);

    expect(
      screen.getByRole("link", { name: /back to sign in/i })
    ).toHaveAttribute("href", "/login");
  });

  it("validates required fields and focuses the first invalid field", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<ResetPasswordForm />);

    await userEvent.click(
      screen.getByRole("button", { name: /^reset password$/i })
    );

    expect(screen.getByText("Email address is required.")).toBeInTheDocument();
    expect(screen.getByText("Reset code is required.")).toBeInTheDocument();
    expect(screen.getByText("New password is required.")).toBeInTheDocument();
    expect(
      screen.getByText("Confirm your new password.")
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("validates email, code format, password length, and confirmation mismatch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<ResetPasswordForm />);

    await userEvent.type(screen.getByLabelText(/work email/i), "not-an-email");
    await userEvent.type(screen.getByLabelText(/reset code/i), "12ab");
    expect(screen.getByLabelText(/reset code/i)).toHaveValue("12");
    await userEvent.type(screen.getByLabelText(/^new password/i), "short");
    await userEvent.type(
      screen.getByLabelText(/confirm new password/i),
      "different"
    );
    await userEvent.click(
      screen.getByRole("button", { name: /^reset password$/i })
    );

    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(
      screen.getByText("Enter the 6-digit reset code.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Password must be at least 8 characters.")
    ).toBeInTheDocument();
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sanitizes the code, supports password visibility controls, submits, and redirects with reset feedback", async () => {
    currentSearch =
      "email=Owner%40Acme.Example.com&next=%2Fjobs%3Ftab%3Dactive";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ message: RESET_MESSAGE }, 200));

    render(<ResetPasswordForm />);

    const codeInput = screen.getByLabelText(/reset code/i);
    expect(codeInput).toHaveAttribute("inputmode", "numeric");
    expect(codeInput).toHaveAttribute("autocomplete", "one-time-code");
    expect(codeInput).toHaveAttribute("maxlength", "6");
    await userEvent.type(codeInput, "12ab3456");
    expect(codeInput).toHaveValue("123456");

    const newPasswordInput = screen.getByLabelText(/^new password/i);
    const confirmPasswordInput = screen.getByLabelText(
      /confirm new password/i
    );
    const showNewPassword = screen.getByRole("button", {
      name: "Show new password",
    });
    expect(showNewPassword).toHaveAttribute("aria-controls", "reset-password");
    expect(
      screen.getByRole("button", { name: "Show password confirmation" })
    ).toHaveAttribute("aria-controls", "reset-confirm-password");

    await userEvent.click(showNewPassword);
    expect(newPasswordInput).toHaveAttribute("type", "text");
    expect(confirmPasswordInput).toHaveAttribute("type", "password");
    expect(
      screen.getByRole("button", { name: "Hide new password" })
    ).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(
      screen.getByRole("button", { name: "Show password confirmation" })
    );
    expect(confirmPasswordInput).toHaveAttribute("type", "text");
    expect(
      screen.getByRole("button", { name: "Hide password confirmation" })
    ).toHaveAttribute("aria-pressed", "true");

    await userEvent.type(newPasswordInput, "NewPassword123!");
    await userEvent.type(confirmPasswordInput, "NewPassword123!");
    await userEvent.click(
      screen.getByRole("button", { name: /^reset password$/i })
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        "/login?reset=1&email=owner%40acme.example.com&next=%2Fjobs%3Ftab%3Dactive"
      )
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain("/auth/reset-password");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      email: "owner@acme.example.com",
      code: "123456",
      new_password: "NewPassword123!",
    });
    expect(new Headers(init?.headers).has("Authorization")).toBe(false);
    expect(getStoredAccessToken()).toBeNull();

    expect(screen.getByText("Password reset")).toBeInTheDocument();
    expect(screen.getByText(RESET_MESSAGE)).toBeInTheDocument();
    expect(newPasswordInput).toHaveValue("");
    expect(confirmPasswordInput).toHaveValue("");
    expect(screen.getByLabelText(/work email/i)).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /^reset password$/i })
    ).toBeDisabled();
  });

  it("drops unsafe next values after a successful reset", async () => {
    currentSearch =
      "email=owner%40acme.example.com&next=https%3A%2F%2Fevil.example%2Fphish";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ message: RESET_MESSAGE }, 200)
    );

    render(<ResetPasswordForm />);
    await fillRequiredFields({ email: "owner@acme.example.com" });
    await userEvent.click(
      screen.getByRole("button", { name: /^reset password$/i })
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        "/login?reset=1&email=owner%40acme.example.com"
      )
    );
  });

  it("uses the default success message when the API response has no message", async () => {
    currentSearch = "email=owner%40acme.example.com";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({}, 200));

    render(<ResetPasswordForm />);
    await fillRequiredFields({ email: "owner@acme.example.com" });
    await userEvent.click(
      screen.getByRole("button", { name: /^reset password$/i })
    );

    await waitFor(() =>
      expect(screen.getByText(RESET_MESSAGE)).toBeInTheDocument()
    );
  });

  it("displays an invalid or expired code error without redirecting and allows retry", async () => {
    currentSearch = "email=owner%40acme.example.com";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid or expired reset code." }, 400)
    );

    render(<ResetPasswordForm />);
    await fillRequiredFields({ email: "owner@acme.example.com" });
    await userEvent.click(
      screen.getByRole("button", { name: /^reset password$/i })
    );

    await waitFor(() =>
      expect(
        screen.getByText("Invalid or expired reset code.")
      ).toBeInTheDocument()
    );
    expect(replaceMock).not.toHaveBeenCalled();
    expect(
      screen.queryByText(RESET_MESSAGE)
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^reset password$/i })
    ).toBeEnabled();
    expect(screen.getByLabelText(/reset code/i)).toBeEnabled();

    await userEvent.click(
      screen.getByRole("button", { name: "Dismiss notification" })
    );
    expect(
      screen.queryByText("Invalid or expired reset code.")
    ).not.toBeInTheDocument();
  });

  it("shows a busy state while resetting the password", async () => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise<Response>(() => undefined)
    );

    render(<ResetPasswordForm />);
    await fillRequiredFields();

    await userEvent.click(
      screen.getByRole("button", { name: /^reset password$/i })
    );

    const busyButton = await screen.findByRole("button", {
      name: /resetting password/i,
    });
    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText(/work email/i)).toBeDisabled();
    expect(screen.getByLabelText(/reset code/i)).toBeDisabled();
    expect(screen.getByLabelText(/^new password/i)).toBeDisabled();
    expect(screen.getByLabelText(/confirm new password/i)).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Show new password" })
    ).toBeDisabled();
  });
});
