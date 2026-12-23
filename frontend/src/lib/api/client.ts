import { getApiBaseUrl } from "@/lib/api/config";
import { ApiError, extractErrorMessage } from "@/lib/api/errors";
import { getStoredAccessToken } from "@/lib/api/token-storage";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type QueryValue = string | number | boolean | null | undefined;
export type QueryParams = Record<string, QueryValue>;

export interface ApiRequestOptions {
  method?: HttpMethod;
  query?: QueryParams;
  body?: unknown;
  headers?: Record<string, string>;
  /** Override token for this request; pass null to omit Authorization header. */
  token?: string | null;
  /** Skip the global unauthorized handler (e.g. during login/session probe). */
  skipUnauthorizedHandler?: boolean;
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
    signal,
  } = options;

  const url = buildUrl(path, query);
  const requestHeaders = new Headers(headers);

  const authToken = token === undefined ? getStoredAccessToken() : token;
  if (authToken) {
    requestHeaders.set("Authorization", `Bearer ${authToken}`);
  }

  let fetchBody: BodyInit | undefined;
  if (body instanceof FormData) {
    fetchBody = body;
  } else if (body !== undefined) {
    if (!requestHeaders.has("Content-Type")) {
      requestHeaders.set("Content-Type", "application/json");
    }
    fetchBody = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: fetchBody,
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(
      "Unable to reach the HireLens API. Verify the backend server is running.",
      0,
      { isNetworkError: true }
    );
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
