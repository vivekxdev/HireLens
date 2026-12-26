import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RegisterForm } from "@/components/auth/register-form";
import {
  ACCESS_TOKEN_STORAGE_KEY,
  getStoredAccessToken,
} from "@/lib/api/token-storage";
import { AuthProvider } from "@/lib/auth/auth-context";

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
  email: "owner@acme.example.com",
  role: "admin",
  created_at: "2026-12-20T00:00:00Z",
};

const registerMessagePayload = {
  message:
    "Check your email for a verification code if this address is eligible to register.",
};

async function fillRegistrationForm({
  firstName = "Ada",
  organizationName = "Acme Corp",
  email = "owner@acme.example.com",
  password = "StrongPass123!",
  confirmPassword = "StrongPass123!",
}: {
  firstName?: string;
  organizationName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
} = {}) {
  await userEvent.type(screen.getByLabelText(/first name/i), firstName);
  await userEvent.type(
    screen.getByLabelText(/organization name/i),
    organizationName
  );
  await userEvent.type(screen.getByLabelText(/work email/i), email);
  await userEvent.type(screen.getByLabelText(/^password/i), password);
  await userEvent.type(screen.getByLabelText(/confirm password/i), confirmPassword);
}

describe("RegisterForm", () => {
  beforeEach(() => {
    replaceMock.mockClear();
    currentSearch = "";
  });

  it("validates minimum password length and password confirmation", async () => {
    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    await fillRegistrationForm({
      password: "short",
      confirmPassword: "mismatch",
    });
    await userEvent.click(
      screen.getByRole("button", { name: /create account/i })
    );

    expect(
      screen.getByText("Password must be at least 8 characters.")
    ).toBeInTheDocument();
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
  });

  it("focuses the first invalid field when submitted empty", async () => {
    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    await userEvent.click(
      screen.getByRole("button", { name: /create account/i })
    );

    expect(screen.getByLabelText(/first name/i)).toHaveFocus();
    expect(
      screen.getByText("First name is required.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Organization name is required.")
    ).toBeInTheDocument();
  });

  it("toggles each password field independently", async () => {
    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    const passwordInput = screen.getByLabelText(/^password/i);
    const confirmInput = screen.getByLabelText(/confirm password/i);
    const showPassword = screen.getByRole("button", { name: "Show password" });
    const showConfirmation = screen.getByRole("button", {
      name: "Show password confirmation",
    });

    expect(passwordInput).toHaveAttribute("type", "password");
    expect(confirmInput).toHaveAttribute("type", "password");
    expect(showPassword).toHaveAttribute("aria-controls", "register-password");
    expect(showConfirmation).toHaveAttribute(
      "aria-controls",
      "register-confirm-password"
    );

    await userEvent.click(showPassword);
    expect(passwordInput).toHaveAttribute("type", "text");
    expect(confirmInput).toHaveAttribute("type", "password");

    await userEvent.click(showConfirmation);
    expect(confirmInput).toHaveAttribute("type", "text");
    expect(
      screen.getByRole("button", { name: "Hide password" })
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", { name: "Hide password confirmation" })
    ).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(
      screen.getByRole("button", { name: "Hide password" })
    );
    expect(passwordInput).toHaveAttribute("type", "password");
    expect(confirmInput).toHaveAttribute("type", "text");
  });

  it("registers and redirects to email verification without logging in", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(registerMessagePayload, 202));

    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    await fillRegistrationForm({
      organizationName: "  Acme Corp  ",
      email: "Owner@Acme.Example.com",
    });
    await userEvent.click(
      screen.getByRole("button", { name: /create account/i })
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        "/verify-email?email=owner%40acme.example.com"
      )
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toContain("/auth/register");
    const requestInit = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(requestInit.body))).toEqual({
      first_name: "Ada",
      organization_name: "Acme Corp",
      email: "owner@acme.example.com",
      password: "StrongPass123!",
    });
    expect(getStoredAccessToken()).toBeNull();
  });

  it("preserves a safe next path through registration and verification", async () => {
    currentSearch = "next=%2Fjobs%3Ftab%3Dactive";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(registerMessagePayload, 202));

    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    expect(
      screen.getByRole("link", { name: /^sign in$/i })
    ).toHaveAttribute("href", "/login?next=%2Fjobs%3Ftab%3Dactive");

    await fillRegistrationForm();
    await userEvent.click(
      screen.getByRole("button", { name: /create account/i })
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        "/verify-email?email=owner%40acme.example.com&next=%2Fjobs%3Ftab%3Dactive"
      )
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("drops unsafe next values from the verification redirect", async () => {
    currentSearch = "next=https%3A%2F%2Fevil.example%2Fphish";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(registerMessagePayload, 202)
    );

    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    expect(
      screen.getByRole("link", { name: /^sign in$/i })
    ).toHaveAttribute("href", "/login");

    await fillRegistrationForm();
    await userEvent.click(
      screen.getByRole("button", { name: /create account/i })
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        "/verify-email?email=owner%40acme.example.com"
      )
    );
  });

  it("normalizes submitted email for the verification redirect without exposing account state", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(registerMessagePayload, 202)
    );

    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    await fillRegistrationForm({ email: "  Owner+Alerts@Acme.Example.com  " });
    await userEvent.click(
      screen.getByRole("button", { name: /create account/i })
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        "/verify-email?email=owner%2Balerts%40acme.example.com"
      )
    );
  });

  it("shows a busy state while creating the workspace", async () => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise<Response>(() => undefined)
    );

    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    await fillRegistrationForm();
    await userEvent.click(
      screen.getByRole("button", { name: /create account/i })
    );

    const busyButton = await screen.findByRole("button", {
      name: /creating workspace/i,
    });
    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText(/organization name/i)).toBeDisabled();
    expect(screen.getByLabelText(/work email/i)).toBeDisabled();
    expect(screen.getByLabelText(/^password/i)).toBeDisabled();
    expect(screen.getByLabelText(/confirm password/i)).toBeDisabled();
  });

  it("shows an email delivery error and stays on the registration form", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          detail:
            "Unable to send verification email right now. Please try again later.",
        },
        503
      )
    );

    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    await fillRegistrationForm();
    await userEvent.click(
      screen.getByRole("button", { name: /create account/i })
    );

    await waitFor(() =>
      expect(
        screen.getByText(
          "Unable to send verification email right now. Please try again later."
        )
      ).toBeInTheDocument()
    );
    expect(replaceMock).not.toHaveBeenCalled();
    expect(getStoredAccessToken()).toBeNull();
  });

  it("does not automatically sign in when registration fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Temporary error" }, 500)
    );

    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    await fillRegistrationForm();
    await userEvent.click(
      screen.getByRole("button", { name: /create account/i })
    );

    await waitFor(() =>
      expect(screen.getByText("Temporary error")).toBeInTheDocument()
    );
    expect(replaceMock).not.toHaveBeenCalled();
    expect(getStoredAccessToken()).toBeNull();
  });

  it("displays duplicate email conflict error clearly", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Email already registered" }, 409)
    );

    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    await fillRegistrationForm();
    await userEvent.click(
      screen.getByRole("button", { name: /create account/i })
    );

    await waitFor(() =>
      expect(screen.getByText("Email already registered")).toBeInTheDocument()
    );
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("redirects authenticated users to the intended destination", async () => {
    window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, "existing-token");
    currentSearch = "next=%2Fjobs";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(userPayload));

    render(
      <AuthProvider>
        <RegisterForm />
      </AuthProvider>
    );

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/jobs"));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
