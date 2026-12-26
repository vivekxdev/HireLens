import * as React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { apiRequest } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import {
  ACCESS_TOKEN_STORAGE_KEY,
  getStoredAccessToken,
  setStoredAccessToken,
} from "@/lib/api/token-storage";
import { AuthProvider, useAuth } from "@/lib/auth/auth-context";
import type { MessageResponse } from "@/lib/types/api";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const mockUser = {
  id: "11111111-1111-1111-1111-111111111111",
  org_id: "22222222-2222-2222-2222-222222222222",
  email: "admin@acme.example.com",
  role: "admin" as const,
  created_at: "2026-12-20T10:00:00Z",
};

function Harness({
  onRegistered,
  onRegisterError,
  onLoginError,
}: {
  onRegistered?: (response: MessageResponse) => void;
  onRegisterError?: (err: unknown) => void;
  onLoginError?: (err: unknown) => void;
}) {
  const { status, user, token, sessionError, register, login, logout, updateToken } =
    useAuth();
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="user">{user?.email ?? "none"}</span>
      <span data-testid="token">{token ?? "none"}</span>
      <span data-testid="error">{sessionError ?? "none"}</span>
      <button
        onClick={() =>
          void login({
            email: "admin@acme.example.com",
            password: "Password123!",
          }).catch((err) => onLoginError?.(err))
        }
      >
        login
      </button>
      <button
        onClick={() =>
          void register({
            organization_name: "  Acme Corp  ",
            email: "Admin@Acme.Example.com",
            password: "Password123!",
          })
            .then((registeredUser) => onRegistered?.(registeredUser))
            .catch((err) => onRegisterError?.(err))
        }
      >
        register
      </button>
      <button onClick={() => logout()}>logout</button>
      <button onClick={() => logout({ revokeServer: false })}>
        logout-local
      </button>
      <button onClick={() => updateToken("password-rotated-token")}>
        update-token
      </button>
    </div>
  );
}

describe("AuthProvider", () => {
  it("hydrates user from stored token via /auth/me", async () => {
    setStoredAccessToken("valid-token");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(mockUser));

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("authenticated")
    );
    expect(screen.getByTestId("user")).toHaveTextContent(mockUser.email);
  });

  it("clears token on 401 during session hydration", async () => {
    setStoredAccessToken("expired-token");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Could not validate credentials" }, 401)
    );

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated")
    );
    expect(getStoredAccessToken()).toBeNull();
    expect(screen.getByTestId("error")).toHaveTextContent(/expired/i);
  });

  it("registers an unverified account without logging in or storing a token", async () => {
    const registerMessage: MessageResponse = {
      message:
        "Check your email for a verification code if this address is eligible to register.",
    };
    let registeredResponse: MessageResponse | undefined;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(registerMessage, 202));

    render(
      <AuthProvider>
        <Harness onRegistered={(res) => (registeredResponse = res)} />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated")
    );

    await userEvent.click(screen.getByRole("button", { name: "register" }));

    await waitFor(() => expect(registeredResponse).toEqual(registerMessage));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toContain("/auth/register");
    const requestInit = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(requestInit.body))).toEqual({
      organization_name: "Acme Corp",
      email: "admin@acme.example.com",
      password: "Password123!",
    });
    expect(getStoredAccessToken()).toBeNull();
    expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated");
    expect(screen.getByTestId("user")).toHaveTextContent("none");
  });

  it("propagates registration errors without creating a session", async () => {
    let capturedError: unknown;
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({ detail: "Email already registered" }, 409)
      );

    render(
      <AuthProvider>
        <Harness onRegisterError={(err) => (capturedError = err)} />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated")
    );

    await userEvent.click(screen.getByRole("button", { name: "register" }));

    await waitFor(() => {
      expect(capturedError).toBeInstanceOf(ApiError);
      expect((capturedError as ApiError).status).toBe(409);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(getStoredAccessToken()).toBeNull();
    expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated");
  });

  it("clears token and user on logout and revokes the server session", async () => {
    setStoredAccessToken("valid-token");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(mockUser))
      .mockResolvedValueOnce(
        jsonResponse({ message: "Signed out successfully." })
      );

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("authenticated")
    );

    await userEvent.click(screen.getByRole("button", { name: "logout" }));
    expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated");
    expect(screen.getByTestId("user")).toHaveTextContent("none");
    expect(screen.getByTestId("token")).toHaveTextContent("none");
    expect(getStoredAccessToken()).toBeNull();
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
    expect(String(fetchSpy.mock.calls[1][0])).toContain("/auth/logout");
    const logoutInit = fetchSpy.mock.calls[1][1] as RequestInit;
    expect(logoutInit.method).toBe("POST");
    expect(
      new Headers(logoutInit.headers).get("Authorization")
    ).toBe("Bearer valid-token");
  });

  it("skips server logout when revokeServer is false", async () => {
    setStoredAccessToken("valid-token");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(mockUser));

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("authenticated")
    );

    await userEvent.click(
      screen.getByRole("button", { name: "logout-local" })
    );
    expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated");
    expect(getStoredAccessToken()).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("updates the stored and in-memory token after password change", async () => {
    setStoredAccessToken("valid-token");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(mockUser));

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("authenticated")
    );

    await userEvent.click(
      screen.getByRole("button", { name: "update-token" })
    );
    expect(screen.getByTestId("token")).toHaveTextContent(
      "password-rotated-token"
    );
    expect(getStoredAccessToken()).toBe("password-rotated-token");
    expect(screen.getByTestId("status")).toHaveTextContent("authenticated");
  });

  it("logs out on cross-tab localStorage.clear() and removal events", async () => {
    setStoredAccessToken("valid-token");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(mockUser));

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("authenticated")
    );

    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: null, newValue: null })
      );
    });

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated")
    );
    expect(screen.getByTestId("user")).toHaveTextContent("none");
  });

  it("re-hydrates session on cross-tab token change", async () => {
    setStoredAccessToken("token-a");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(mockUser))
      .mockResolvedValueOnce(
        jsonResponse({ ...mockUser, email: "other@acme.example.com" })
      );

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("user")).toHaveTextContent(mockUser.email)
    );

    setStoredAccessToken("token-b");
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: ACCESS_TOKEN_STORAGE_KEY,
          newValue: "token-b",
        })
      );
    });

    await waitFor(() =>
      expect(screen.getByTestId("user")).toHaveTextContent(
        "other@acme.example.com"
      )
    );
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("ignores stale 401 responses from an older superseded token", async () => {
    setStoredAccessToken("new-active-token");
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(mockUser))
      .mockResolvedValueOnce(
        jsonResponse({ detail: "Could not validate credentials" }, 401)
      );

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("authenticated")
    );

    await expect(
      apiRequest("/api/v1/jobs", { token: "old-expired-token" })
    ).rejects.toBeInstanceOf(ApiError);

    expect(screen.getByTestId("status")).toHaveTextContent("authenticated");
    expect(getStoredAccessToken()).toBe("new-active-token");
  });

  it("prevents a slow stale hydrateSession 401 from wiping a newer login", async () => {
    setStoredAccessToken("stale-token");
    let rejectStaleMe!: (reason: Response) => void;
    const staleMePromise = new Promise<Response>((resolve) => {
      rejectStaleMe = resolve;
    });

    vi.spyOn(globalThis, "fetch")
      .mockReturnValueOnce(staleMePromise)
      .mockResolvedValueOnce(
        jsonResponse({ access_token: "fresh-token", token_type: "bearer" })
      )
      .mockResolvedValueOnce(jsonResponse(mockUser));

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await userEvent.click(screen.getByRole("button", { name: "login" }));

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("authenticated")
    );
    expect(getStoredAccessToken()).toBe("fresh-token");

    // Resolve stale /auth/me with 401 AFTER login succeeded
    act(() => {
      rejectStaleMe(
        jsonResponse({ detail: "Could not validate credentials" }, 401)
      );
    });

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("authenticated")
    );
    expect(getStoredAccessToken()).toBe("fresh-token");
  });

  it("preserves stored token when /auth/me fails with a network error", async () => {
    setStoredAccessToken("valid-token");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new TypeError("Failed to fetch")
    );

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated")
    );
    expect(getStoredAccessToken()).toBe("valid-token");
    expect(screen.getByTestId("error")).toHaveTextContent(
      /Unable to reach the HireLens API/i
    );
  });

  it("rejects empty access_token responses on login", async () => {
    let capturedError: unknown;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ access_token: "   ", token_type: "bearer" })
    );

    render(
      <AuthProvider>
        <Harness onLoginError={(err) => (capturedError = err)} />
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated")
    );

    await userEvent.click(screen.getByRole("button", { name: "login" }));
    await waitFor(() => expect(capturedError).toBeInstanceOf(ApiError));
    expect(getStoredAccessToken()).toBeNull();
    expect(screen.getByTestId("status")).toHaveTextContent("unauthenticated");
  });
});
