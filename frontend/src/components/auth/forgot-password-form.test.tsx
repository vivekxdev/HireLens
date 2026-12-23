import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

let currentSearch = "";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const FORGOT_MESSAGE =
  "If an account exists for that email address, a password reset code has been sent.";

describe("ForgotPasswordForm", () => {
  beforeEach(() => {
    currentSearch = "";
  });

  it("prefills an email address provided in the query string", () => {
    currentSearch = "email=Owner%40Acme.Example.com";

    render(<ForgotPasswordForm />);

    expect(screen.getByLabelText(/work email/i)).toHaveValue(
      "Owner@Acme.Example.com"
    );
  });

  it("validates the email field and focuses the first invalid field", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<ForgotPasswordForm />);

    await userEvent.click(
      screen.getByRole("button", { name: /send reset code/i })
    );
    expect(screen.getByText("Email address is required.")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveFocus();

    await userEvent.type(screen.getByLabelText(/work email/i), "not-an-email");
    await userEvent.click(
      screen.getByRole("button", { name: /send reset code/i })
    );
    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("requests a reset code, shows the generic success, and links to reset-password with a safe next path", async () => {
    currentSearch = "next=%2Fjobs%3Ftab%3Dactive";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ message: FORGOT_MESSAGE }, 202));

    render(<ForgotPasswordForm />);

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "  Owner@Acme.Example.com "
    );
    await userEvent.click(
      screen.getByRole("button", { name: /send reset code/i })
    );

    await waitFor(() =>
      expect(screen.getByText(FORGOT_MESSAGE)).toBeInTheDocument()
    );
    expect(screen.getByText("Check your email")).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain("/auth/forgot-password");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      email: "owner@acme.example.com",
    });
    expect(new Headers(init?.headers).has("Authorization")).toBe(false);
    expect(
      screen.getByRole("link", { name: /enter reset code/i })
    ).toHaveAttribute(
      "href",
      "/reset-password?email=owner%40acme.example.com&next=%2Fjobs%3Ftab%3Dactive"
    );
    expect(
      screen.getByRole("link", { name: /back to sign in/i })
    ).toHaveAttribute("href", "/login?next=%2Fjobs%3Ftab%3Dactive");
    expect(
      screen.getByRole("button", { name: /send reset code/i })
    ).toBeEnabled();
  });

  it("drops unsafe next values from the back link and reset link", async () => {
    currentSearch = "next=https%3A%2F%2Fevil.example%2Fphish";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ message: FORGOT_MESSAGE }, 202)
    );

    render(<ForgotPasswordForm />);

    expect(
      screen.getByRole("link", { name: /back to sign in/i })
    ).toHaveAttribute("href", "/login");

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "owner@acme.example.com"
    );
    await userEvent.click(
      screen.getByRole("button", { name: /send reset code/i })
    );

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: /enter reset code/i })
      ).toHaveAttribute(
        "href",
        "/reset-password?email=owner%40acme.example.com"
      )
    );
  });

  it("uses the generic message when the API response has no message", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({}, 202));

    render(<ForgotPasswordForm />);

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "owner@acme.example.com"
    );
    await userEvent.click(
      screen.getByRole("button", { name: /send reset code/i })
    );

    await waitFor(() =>
      expect(screen.getByText(FORGOT_MESSAGE)).toBeInTheDocument()
    );
  });

  it("clears the success state when the email is edited", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ message: FORGOT_MESSAGE }, 202)
    );

    render(<ForgotPasswordForm />);

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "owner@acme.example.com"
    );
    await userEvent.click(
      screen.getByRole("button", { name: /send reset code/i })
    );
    await waitFor(() =>
      expect(screen.getByText(FORGOT_MESSAGE)).toBeInTheDocument()
    );

    await userEvent.type(screen.getByLabelText(/work email/i), "x");

    expect(screen.queryByText(FORGOT_MESSAGE)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /enter reset code/i })
    ).not.toBeInTheDocument();
  });

  it("displays and dismisses API errors without showing a success state", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        { detail: "Please wait before requesting another password reset code." },
        429
      )
    );

    render(<ForgotPasswordForm />);

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "owner@acme.example.com"
    );
    await userEvent.click(
      screen.getByRole("button", { name: /send reset code/i })
    );

    await waitFor(() =>
      expect(
        screen.getByText(
          "Please wait before requesting another password reset code."
        )
      ).toBeInTheDocument()
    );
    expect(screen.queryByText(FORGOT_MESSAGE)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /enter reset code/i })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /send reset code/i })
    ).toBeEnabled();

    await userEvent.click(
      screen.getByRole("button", { name: "Dismiss notification" })
    );
    expect(
      screen.queryByText(
        "Please wait before requesting another password reset code."
      )
    ).not.toBeInTheDocument();
  });

  it("shows a busy state while requesting a reset code", async () => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise<Response>(() => undefined)
    );

    render(<ForgotPasswordForm />);

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "owner@acme.example.com"
    );
    await userEvent.click(
      screen.getByRole("button", { name: /send reset code/i })
    );

    const busyButton = await screen.findByRole("button", {
      name: /sending reset code/i,
    });
    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText(/work email/i)).toBeDisabled();
  });
});
