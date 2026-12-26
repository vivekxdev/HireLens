import { getApiBaseUrl } from "@/lib/api/config";
import { ApiError, extractErrorMessage } from "@/lib/api/errors";
import { getStoredAccessToken } from "@/lib/api/token-storage";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type QueryValue = string | number | boolean | null | undefined;
export type QueryParams = Record<string, QueryValue>;

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
export const DEFAULT_UPLOAD_TIMEOUT_MS = 120_000;

export interface ApiRequestOptions {
  method?: HttpMethod;
  query?: QueryParams;
  body?: unknown;
  headers?: Record<string, string>;
  /** Override token for this request; pass null to omit Authorization header. */
  token?: string | null;
  /** Skip the global unauthorized handler (e.g. during login/session probe). */
  skipUnauthorizedHandler?: boolean;
  /** Request timeout in milliseconds; defaults to 30s (120s for FormData uploads). */
  timeoutMs?: number;
  signal?: AbortSignal;
}

type UnauthorizedListener = (failedToken: string) => void;

const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function buildUrl(path: string, query?: QueryParams): string {
  const base = getApiBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  let url: URL;
  try {
    url = new URL(`${base}${normalizedPath}`);
  } catch {
    throw new ApiError(
      "Invalid API base URL configuration. Set NEXT_PUBLIC_API_BASE_URL to a valid http(s) origin.",
      0,
      { isNetworkError: true }
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ApiError(
      "Invalid API base URL configuration. Set NEXT_PUBLIC_API_BASE_URL to a valid http(s) origin.",
      0,
      { isNetworkError: true }
    );
  }

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
  }

  return url.toString();
}

async function parseResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const text = await response.text();
    if (!text) return undefined;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      if (response.ok) {
        throw new ApiError(
          "Received an invalid JSON response from the server.",
          response.status
        );
      }
      return undefined;
    }
  }
  const text = await response.text();
  return text.length > 0 ? text : undefined;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    method = "GET",
    query,
    body,
    headers = {},
    token,
    skipUnauthorizedHandler = false,
    timeoutMs,
    signal,
  } = options;

  const url = buildUrl(path, query);
  const requestHeaders = new Headers(headers);

  const authToken = token === undefined ? getStoredAccessToken() : token;
  if (authToken) {
    requestHeaders.set("Authorization", `Bearer ${authToken}`);
  }

  const isFormData = body instanceof FormData;
  let fetchBody: BodyInit | undefined;
  if (isFormData) {
    fetchBody = body;
  } else if (body !== undefined) {
    if (!requestHeaders.has("Content-Type")) {
      requestHeaders.set("Content-Type", "application/json");
    }
    fetchBody = JSON.stringify(body);
  }

  const effectiveTimeoutMs =
    timeoutMs ??
    (isFormData ? DEFAULT_UPLOAD_TIMEOUT_MS : DEFAULT_REQUEST_TIMEOUT_MS);
  const requestController = new AbortController();
  let timedOut = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  const handleExternalAbort = () => {
    requestController.abort(signal?.reason);
  };

  if (signal) {
    if (signal.aborted) {
      requestController.abort(signal.reason);
    } else {
      signal.addEventListener("abort", handleExternalAbort, { once: true });
    }
  }

  if (effectiveTimeoutMs > 0) {
    timeoutId = setTimeout(() => {
      timedOut = true;
      requestController.abort();
    }, effectiveTimeoutMs);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: fetchBody,
      signal: requestController.signal,
    });
  } catch (error) {
    if (timedOut) {
      throw new ApiError(
        "The request timed out. Please check your connection and try again.",
        0,
        { isNetworkError: true }
      );
    }
    if (
      signal?.aborted ||
      (error instanceof DOMException && error.name === "AbortError")
    ) {
      throw error;
    }
    throw new ApiError(
      "Unable to reach the HireLens API. Verify the backend server is running.",
      0,
      { isNetworkError: true }
    );
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
    if (signal) signal.removeEventListener("abort", handleExternalAbort);
  }

  const parsedBody = await parseResponseBody(response);

  if (!response.ok) {
    if (response.status === 401 && !skipUnauthorizedHandler && authToken) {
      unauthorizedListeners.forEach((listener) => listener(authToken));
    }
    const detail =
      parsedBody && typeof parsedBody === "object" && "detail" in parsedBody
        ? (parsedBody as { detail?: unknown }).detail
        : parsedBody;
    throw new ApiError(extractErrorMessage(response.status, parsedBody), response.status, {
      detail,
    });
  }

  return parsedBody as T;
}
