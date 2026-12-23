import * as React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProtectedRoute } from "@/components/auth/protected-route";
import { AuthProvider } from "@/lib/auth/auth-context";
import { setStoredAccessToken } from "@/lib/api/token-storage";

const replaceMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
  usePathname: () => "/jobs",
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("ProtectedRoute", () => {
  beforeEach(() => {
    replaceMock.mockClear();
  });

  it("redirects unauthenticated users to /login with next param", async () => {
    render(
      <AuthProvider>
        <ProtectedRoute>
          <div>Secret workspace</div>
        </ProtectedRoute>
      </AuthProvider>
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith("/login?next=%2Fjobs")
    );
    expect(screen.queryByText("Secret workspace")).not.toBeInTheDocument();
  });

  it("renders protected children when session is valid", async () => {
    setStoredAccessToken("valid-jwt");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        id: "u1",
        org_id: "o1",
        email: "recruiter@acme.example.com",
        role: "recruiter",
        created_at: "2026-12-20T00:00:00Z",
      })
    );

    render(
      <AuthProvider>
        <ProtectedRoute>
          <div>Secret workspace</div>
        </ProtectedRoute>
      </AuthProvider>
    );

    await waitFor(() =>
      expect(screen.getByText("Secret workspace")).toBeInTheDocument()
    );
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("shows retry UI instead of redirecting on backend network outage", async () => {
    setStoredAccessToken("valid-jwt");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new TypeError("Failed to fetch")
    );

    render(
      <AuthProvider>
        <ProtectedRoute>
          <div>Secret workspace</div>
        </ProtectedRoute>
      </AuthProvider>
    );

    await waitFor(() =>
      expect(
        screen.getByText(/unable to reach hirelens api/i)
      ).toBeInTheDocument()
    );
    expect(replaceMock).not.toHaveBeenCalled();
  });
});
