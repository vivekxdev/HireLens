import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/login-form";
import { AuthProvider } from "@/lib/auth/auth-context";
import { ACCESS_TOKEN_STORAGE_KEY } from "@/lib/api/token-storage";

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

const userPayload = {
  id: "u1",
  org_id: "o1",
  email: "admin@acme.example.com",
  role: "admin",
  created_at: "2026-12-20T00:00:00Z",
};

describe("LoginForm", () => {
  beforeEach(() => {
    replaceMock.mockClear();
    currentSearch = "";
  });

  it("shows validation errors when submitted empty and focuses the first invalid field", async () => {
    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(screen.getByText("Email address is required.")).toBeInTheDocument();
    expect(screen.getByText("Password is required.")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveFocus();
  });

  it("toggles password visibility and links to forgot password", async () => {
    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    const passwordInput = screen.getByLabelText(/^password/i);
    const showButton = screen.getByRole("button", { name: "Show password" });

    expect(passwordInput).toHaveAttribute("type", "password");
    expect(showButton).toHaveAttribute("aria-pressed", "false");
    expect(showButton).toHaveAttribute("aria-controls", "login-password");
    expect(
      screen.getByRole("link", { name: /forgot password/i })
    ).toHaveAttribute("href", "/forgot-password");

    await userEvent.click(showButton);
    expect(passwordInput).toHaveAttribute("type", "text");
    const hideButton = screen.getByRole("button", { name: "Hide password" });
    expect(hideButton).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(hideButton);
    expect(passwordInput).toHaveAttribute("type", "password");
  });

  it("shows account-created confirmation and prefills the returned email", () => {
    currentSearch = "registered=1&email=admin%40acme.example.com";

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    expect(screen.getByText("Account created")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveValue(
      "admin@acme.example.com"
    );
  });

  it("shows verified confirmation and prefills the verified email", () => {
    currentSearch = "verified=1&email=admin%40acme.example.com";

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    expect(screen.getByText("Email verified")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveValue(
      "admin@acme.example.com"
    );
  });

  it("shows password-updated confirmation and preserves safe next on the forgot-password link", () => {
    currentSearch =
      "reset=1&email=admin%40acme.example.com&next=%2Fjobs%3Ftab%3Dactive";

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    expect(screen.getByText("Password updated")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveValue(
      "admin@acme.example.com"
    );
    expect(
      screen.getByRole("link", { name: /forgot password/i })
    ).toHaveAttribute("href", "/forgot-password?next=%2Fjobs%3Ftab%3Dactive");
  });

  it("drops unsafe next values from the forgot-password link", () => {
    currentSearch = "next=https%3A%2F%2Fevil.example%2Fphish";

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    expect(
      screen.getByRole("link", { name: /forgot password/i })
    ).toHaveAttribute("href", "/forgot-password");
  });

  it("links unverified users to verification with a safe next path", async () => {
    currentSearch = "next=%2Fjobs%3Ftab%3Dactive";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          detail:
            "Email address is not verified. Please verify your email before signing in.",
        },
        403
      )
    );

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "Admin@Acme.Example.com"
    );
    await userEvent.type(screen.getByLabelText(/^password/i), "Password123!");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() =>
      expect(
        screen.getByText(
          "Email address is not verified. Please verify your email before signing in."
        )
      ).toBeInTheDocument()
    );
    const verifyLink = screen.getByRole("link", {
      name: /verify your email/i,
    });
    expect(verifyLink).toHaveAttribute(
      "href",
      "/verify-email?email=admin%40acme.example.com&next=%2Fjobs%3Ftab%3Dactive"
    );
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("drops unsafe next values when linking an unverified user to verification", async () => {
    currentSearch = "next=%2F%2Fevil.example%2Fphish";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          detail:
            "Email address is not verified. Please verify your email before signing in.",
        },
        403
      )
    );

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "admin@acme.example.com"
    );
    await userEvent.type(screen.getByLabelText(/^password/i), "Password123!");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: /verify your email/i })
      ).toHaveAttribute(
        "href",
        "/verify-email?email=admin%40acme.example.com"
      )
    );
  });

  it("clears the unverified-email link when the email is edited", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          detail:
            "Email address is not verified. Please verify your email before signing in.",
        },
        403
      )
    );

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "admin@acme.example.com"
    );
    await userEvent.type(screen.getByLabelText(/^password/i), "Password123!");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() =>
      expect(
        screen.getByRole("link", { name: /verify your email/i })
      ).toBeInTheDocument()
    );

    await userEvent.type(screen.getByLabelText(/work email/i), "x");
    expect(
      screen.queryByRole("link", { name: /verify your email/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        "Email address is not verified. Please verify your email before signing in."
      )
    ).not.toBeInTheDocument();
  });

  it("propagates a safe next path to registration and drops unsafe paths", () => {
    currentSearch = "next=%2Fjobs%3Ftab%3Dactive";

    const { unmount } = render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    expect(
      screen.getByRole("link", { name: /create an organization account/i })
    ).toHaveAttribute("href", "/register?next=%2Fjobs%3Ftab%3Dactive");

    unmount();
    currentSearch = "next=%2F%2Fevil.example%2Fphish";

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    expect(
      screen.getByRole("link", { name: /create an organization account/i })
    ).toHaveAttribute("href", "/register");
  });

  it("signs in and redirects to safe next path", async () => {
    currentSearch = "next=%2Fjobs";
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({ access_token: "jwt-123", token_type: "bearer" })
      )
      .mockResolvedValueOnce(jsonResponse(userPayload));

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "admin@acme.example.com"
    );
    await userEvent.type(screen.getByLabelText(/^password/i), "Password123!");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/jobs"));
  });

  it("redirects unsafe next values to the dashboard", async () => {
    currentSearch = "next=https%3A%2F%2Fevil.example%2Fphish";
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({ access_token: "jwt-123", token_type: "bearer" })
      )
      .mockResolvedValueOnce(jsonResponse(userPayload));

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "admin@acme.example.com"
    );
    await userEvent.type(screen.getByLabelText(/^password/i), "Password123!");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/dashboard")
    );
  });

  it("shows a busy state while signing in", async () => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise<Response>(() => undefined)
    );

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "admin@acme.example.com"
    );
    await userEvent.type(screen.getByLabelText(/^password/i), "Password123!");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    const busyButton = await screen.findByRole("button", {
      name: /signing in/i,
    });
    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText(/work email/i)).toBeDisabled();
    expect(screen.getByLabelText(/^password/i)).toBeDisabled();
  });

  it("displays and dismisses API error message on invalid credentials", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid email or password" }, 401)
    );

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await userEvent.type(
      screen.getByLabelText(/work email/i),
      "admin@acme.example.com"
    );
    await userEvent.type(screen.getByLabelText(/^password/i), "wrongpass");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() =>
      expect(screen.getByText("Invalid email or password")).toBeInTheDocument()
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Dismiss notification" })
    );
    expect(
      screen.queryByText("Invalid email or password")
    ).not.toBeInTheDocument();
  });

  it("redirects authenticated users to the intended destination", async () => {
    window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, "existing-token");
    currentSearch = "next=%2Fjobs%3Ftab%3Dactive";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(userPayload));

    render(
      <AuthProvider>
        <LoginForm />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/jobs?tab=active")
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
