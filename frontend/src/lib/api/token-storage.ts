export const ACCESS_TOKEN_STORAGE_KEY = "hirelens.access_token";

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

export function getStoredAccessToken(): string | null {
  if (!isBrowser()) return null;
  try {
    const token = window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
    return token && token.trim().length > 0 ? token : null;
  } catch {
    return null;
  }
}

export function setStoredAccessToken(token: string): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully.
  }
}

export function clearStoredAccessToken(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors gracefully.
  }
}
