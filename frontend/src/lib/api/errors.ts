export interface FastApiValidationIssue {
  loc?: Array<string | number>;
  msg?: string;
  type?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly detail: unknown;
  readonly isNetworkError: boolean;

  constructor(
    message: string,
    status: number,
    options?: { detail?: unknown; isNetworkError?: boolean }
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = options?.detail;
    this.isNetworkError = options?.isNetworkError ?? false;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isConflict(): boolean {
    return this.status === 409;
  }

  get isValidationError(): boolean {
    return this.status === 422;
  }
}

export function extractErrorMessage(
  status: number,
  body: unknown
): string {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail?: unknown }).detail;
    if (typeof detail === "string" && detail.trim().length > 0) {
      return detail;
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const messages = detail
        .map((issue) => {
          if (typeof issue === "string") return issue;
          if (issue && typeof issue === "object" && "msg" in issue) {
            const msg = String((issue as FastApiValidationIssue).msg ?? "");
            const loc = Array.isArray((issue as FastApiValidationIssue).loc)
              ? (issue as FastApiValidationIssue).loc!
                  .filter((part) => part !== "body")
                  .join(".")
              : "";
            const cleaned = msg.replace(/^Value error,\s*/i, "");
            return loc ? `${loc}: ${cleaned}` : cleaned;
          }
          return "";
        })
        .filter(Boolean);
      if (messages.length > 0) {
        return messages.join(" ");
      }
    }
  }

  switch (status) {
    case 401:
      return "Your session has expired or credentials are invalid.";
    case 403:
      return "You do not have permission to perform this action.";
    case 404:
      return "The requested resource was not found.";
    case 409:
      return "This request conflicts with existing data.";
    case 422:
      return "Please check your input and try again.";
    case 500:
      return "The server encountered an unexpected error. Please try again.";
    default:
      return `Request failed with status ${status}.`;
  }
}

export function getReadableErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}
