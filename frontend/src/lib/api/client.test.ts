import { describe, expect, it, vi } from "vitest";
import { apiRequest, onUnauthorized } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import { setStoredAccessToken } from "@/lib/api/token-storage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("apiRequest", () => {
  it("attaches stored Bearer token and omits empty query parameters", async () => {
    setStoredAccessToken("test-jwt-token");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ items: [], total: 0 }));

    await apiRequest("/api/v1/jobs", {
      query: { page: 1, search: "", status: undefined, department: "Engineering" },
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe(
      "http://127.0.0.1:8000/api/v1/jobs?page=1&department=Engineering"
    );
    const headers = init?.headers as Headers;
    expect(headers.get("Authorization")).toBe("Bearer test-jwt-token");
  });

  it("omits Authorization header when token is explicitly null", async () => {
    setStoredAccessToken("stale-token");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ access_token: "fresh", token_type: "bearer" }));

    await apiRequest("/auth/login", {
      method: "POST",
      token: null,
      body: { email: "a@example.com", password: "password123" },
    });

    const headers = fetchSpy.mock.calls[0][1]?.headers as Headers;
    expect(headers.get("Authorization")).toBeNull();
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("parses FastAPI validation error arrays cleanly", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          detail: [
            {
              loc: ["body", "organization_name"],
              msg: "Value error, Organization name must not be blank",
            },
          ],
        },
        422
      )
    );

    await expect(apiRequest("/auth/register", { method: "POST", body: {} })).rejects.toMatchObject({
      name: "ApiError",
      status: 422,
      message: "organization_name: Organization name must not be blank",
    });
  });

  it("notifies unauthorized listeners with the failing token on 401", async () => {
    setStoredAccessToken("expired-token");
    const listener = vi.fn();
    const unsubscribe = onUnauthorized(listener);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Could not validate credentials" }, 401)
    );

    try {
      await expect(apiRequest("/api/v1/jobs")).rejects.toBeInstanceOf(ApiError);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith("expired-token");
    } finally {
      unsubscribe();
    }
  });

  it("throws a clear ApiError when NEXT_PUBLIC_API_BASE_URL is invalid", async () => {
    const previous = process.env.NEXT_PUBLIC_API_BASE_URL;
    process.env.NEXT_PUBLIC_API_BASE_URL = "api.hirelens.invalid";
    try {
      await expect(apiRequest("/health", { token: null })).rejects.toMatchObject({
        name: "ApiError",
        status: 0,
        isNetworkError: true,
        message: expect.stringMatching(/Invalid API base URL configuration/i),
      });
    } finally {
      if (previous === undefined) {
        delete process.env.NEXT_PUBLIC_API_BASE_URL;
      } else {
        process.env.NEXT_PUBLIC_API_BASE_URL = previous;
      }
    }
  });

  it("returns undefined for 204 No Content responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(null, { status: 204 })
    );
    const result = await apiRequest("/api/v1/jobs/123", { method: "DELETE" });
    expect(result).toBeUndefined();
  });

  it("wraps fetch failures in a network ApiError", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(apiRequest("/health", { token: null })).rejects.toMatchObject({
      status: 0,
      isNetworkError: true,
    });
  });

  it("throws a clear timeout ApiError when a request exceeds timeoutMs", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        })
    );
    await expect(
      apiRequest("/health", { token: null, timeoutMs: 15 })
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 0,
      isNetworkError: true,
      message: expect.stringMatching(/timed out/i),
    });
  });

  it("rethrows caller AbortError without converting it to a timeout error", async () => {
    const controller = new AbortController();
    vi.spyOn(globalThis, "fetch").mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        })
    );
    const pending = apiRequest("/health", {
      token: null,
      timeoutMs: 5000,
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects non-http(s) API base URLs", async () => {
    const previous = process.env.NEXT_PUBLIC_API_BASE_URL;
    process.env.NEXT_PUBLIC_API_BASE_URL = "ftp://api.hirelens.invalid";
    try {
      await expect(apiRequest("/health", { token: null })).rejects.toMatchObject({
        status: 0,
        isNetworkError: true,
        message: expect.stringMatching(/Invalid API base URL configuration/i),
      });
    } finally {
      if (previous === undefined) {
        delete process.env.NEXT_PUBLIC_API_BASE_URL;
      } else {
        process.env.NEXT_PUBLIC_API_BASE_URL = previous;
      }
    }
  });

  it("throws an ApiError on malformed JSON for 2xx responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("{not-json", {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    await expect(apiRequest("/api/v1/jobs", { token: null })).rejects.toMatchObject({
      name: "ApiError",
      status: 200,
      message: expect.stringMatching(/invalid JSON/i),
    });
  });

  it("surfaces HTTP 5xx server errors cleanly", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Internal server error" }, 500)
    );
    await expect(apiRequest("/api/v1/jobs", { token: null })).rejects.toMatchObject({
      name: "ApiError",
      status: 500,
      message: "Internal server error",
    });
  });
});
