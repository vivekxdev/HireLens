"use client";

import * as React from "react";
import { onUnauthorized } from "@/lib/api/client";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { authApi } from "@/lib/api/services";
import {
  ACCESS_TOKEN_STORAGE_KEY,
  clearStoredAccessToken,
  getStoredAccessToken,
  setStoredAccessToken,
} from "@/lib/api/token-storage";
import type {
  LoginRequest,
  MessageResponse,
  RegisterRequest,
  UserRead,
} from "@/lib/types/api";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export interface AuthContextValue {
  user: UserRead | null;
  token: string | null;
  status: AuthStatus;
  sessionError: string | null;
  isNetworkSessionError: boolean;
  login: (credentials: LoginRequest) => Promise<UserRead>;
  register: (payload: RegisterRequest) => Promise<MessageResponse>;
  logout: (options?: { revokeServer?: boolean }) => void;
  updateToken: (nextToken: string) => void;
  refreshUser: () => Promise<void>;
  clearSessionError: () => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<UserRead | null>(null);
  const [token, setToken] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<AuthStatus>("loading");
  const [sessionError, setSessionError] = React.useState<string | null>(null);
  const [isNetworkSessionError, setIsNetworkSessionError] =
    React.useState(false);
  const authEpochRef = React.useRef(0);

  const hydrateSession = React.useCallback(async () => {
    const requestEpoch = ++authEpochRef.current;
    const storedToken = getStoredAccessToken();
    if (!storedToken) {
      setUser(null);
      setToken(null);
      setIsNetworkSessionError(false);
      setStatus("unauthenticated");
      return;
    }

    setStatus("loading");
    setIsNetworkSessionError(false);
    try {
      const currentUser = await authApi.me({
        token: storedToken,
        skipUnauthorizedHandler: true,
      });
      if (requestEpoch !== authEpochRef.current) return;
      setToken(storedToken);
      setUser(currentUser);
      setSessionError(null);
      setStatus("authenticated");
    } catch (error) {
      if (requestEpoch !== authEpochRef.current) return;
      if (error instanceof ApiError && error.isUnauthorized) {
        clearStoredAccessToken();
        setToken(null);
        setUser(null);
        setIsNetworkSessionError(false);
        setSessionError("Your session has expired. Please sign in again.");
        setStatus("unauthenticated");
      } else {
        setToken(storedToken);
        setUser(null);
        setIsNetworkSessionError(true);
        setSessionError(
          getReadableErrorMessage(
            error,
            "Unable to verify your session right now."
          )
        );
        setStatus("unauthenticated");
      }
    }
  }, []);

  React.useEffect(() => {
    void hydrateSession();
    return () => {
      authEpochRef.current += 1;
    };
  }, [hydrateSession]);

  React.useEffect(() => {
    return onUnauthorized((failedToken) => {
      const currentStoredToken = getStoredAccessToken();
      if (currentStoredToken && currentStoredToken !== failedToken) {
        return;
      }
      authEpochRef.current += 1;
      clearStoredAccessToken();
      setToken(null);
      setUser(null);
      setIsNetworkSessionError(false);
      setSessionError("Your session has expired. Please sign in again.");
      setStatus("unauthenticated");
    });
  }, []);

  React.useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== ACCESS_TOKEN_STORAGE_KEY) return;
      const nextToken = event.newValue?.trim() ?? "";
      if (!nextToken) {
        authEpochRef.current += 1;
        setToken(null);
        setUser(null);
        setIsNetworkSessionError(false);
        setStatus("unauthenticated");
      } else if (nextToken !== token) {
        void hydrateSession();
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [hydrateSession, token]);

  const establishSession = React.useCallback(
    async (accessToken: string): Promise<UserRead> => {
      const requestEpoch = ++authEpochRef.current;
      setStoredAccessToken(accessToken);
      try {
        const currentUser = await authApi.me({
          token: accessToken,
          skipUnauthorizedHandler: true,
        });
        if (requestEpoch === authEpochRef.current) {
          setToken(accessToken);
          setUser(currentUser);
          setSessionError(null);
          setIsNetworkSessionError(false);
          setStatus("authenticated");
        }
        return currentUser;
      } catch (error) {
        if (requestEpoch === authEpochRef.current) {
          clearStoredAccessToken();
          setToken(null);
          setUser(null);
          setStatus("unauthenticated");
        }
        throw error;
      }
    },
    []
  );

  const login = React.useCallback(
    async (credentials: LoginRequest): Promise<UserRead> => {
      const normalized: LoginRequest = {
        email: credentials.email.trim().toLowerCase(),
        password: credentials.password,
      };
      const tokenResponse = await authApi.login(normalized);
      if (
        !tokenResponse ||
        typeof tokenResponse.access_token !== "string" ||
        tokenResponse.access_token.trim().length === 0
      ) {
        throw new ApiError(
          "The server returned an invalid authentication response.",
          502
        );
      }
      return establishSession(tokenResponse.access_token);
    },
    [establishSession]
  );

  const register = React.useCallback(
    async (payload: RegisterRequest): Promise<MessageResponse> => {
      const trimmedFirstName = payload.first_name?.trim();
      const normalized: RegisterRequest = {
        email: payload.email.trim().toLowerCase(),
        ...(trimmedFirstName ? { first_name: trimmedFirstName } : {}),
        password: payload.password,
        organization_name: payload.organization_name.trim(),
      };
      return authApi.register(normalized);
    },
    []
  );

  const logout = React.useCallback(
    (options?: { revokeServer?: boolean }) => {
      const currentToken = getStoredAccessToken();
      authEpochRef.current += 1;
      clearStoredAccessToken();
      setToken(null);
      setUser(null);
      setSessionError(null);
      setIsNetworkSessionError(false);
      setStatus("unauthenticated");
      if (options?.revokeServer !== false && currentToken) {
        void authApi.logout(currentToken).catch(() => undefined);
      }
    },
    []
  );

  const updateToken = React.useCallback((nextToken: string) => {
    const trimmed = nextToken.trim();
    if (!trimmed) return;
    setStoredAccessToken(trimmed);
    setToken(trimmed);
  }, []);

  const clearSessionError = React.useCallback(() => {
    setSessionError(null);
  }, []);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      status,
      sessionError,
      isNetworkSessionError,
      login,
      register,
      logout,
      updateToken,
      refreshUser: hydrateSession,
      clearSessionError,
    }),
    [
      user,
      token,
      status,
      sessionError,
      isNetworkSessionError,
      login,
      register,
      logout,
      updateToken,
      hydrateSession,
      clearSessionError,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
