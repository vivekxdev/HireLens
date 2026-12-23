"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { RefreshCw, WifiOff } from "lucide-react";
import { useAuth } from "@/lib/auth/auth-context";
import { Button, FullPageLoader } from "@/components/ui";

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const {
    status,
    user,
    sessionError,
    isNetworkSessionError,
    refreshUser,
    logout,
  } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const wasAuthenticatedRef = React.useRef(false);

  React.useEffect(() => {
    if (status === "authenticated") {
      wasAuthenticatedRef.current = true;
      return;
    }
    if (status === "unauthenticated" && !isNetworkSessionError) {
      // Explicit manual logout clears sessionError; do not carry the old route into ?next=.
      const isManualLogout = wasAuthenticatedRef.current && !sessionError;
      wasAuthenticatedRef.current = false;
      const next =
        !isManualLogout && pathname && pathname !== "/"
          ? `?next=${encodeURIComponent(pathname)}`
          : "";
      router.replace(`/login${next}`);
    }
  }, [status, isNetworkSessionError, sessionError, pathname, router]);

  if (status === "loading") {
    return <FullPageLoader label="Verifying your session..." />;
  }

  if (status === "unauthenticated" && isNetworkSessionError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <div className="w-full max-w-md rounded-[var(--radius-card)] border border-border-subtle bg-surface p-8 text-center shadow-[var(--shadow-card)]">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-[var(--radius-card)] bg-warning-50 text-warning-600 ring-1 ring-inset ring-warning-200">
            <WifiOff className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold text-text-primary">
            Unable to reach HireLens API
          </h1>
          <p className="mt-2 text-sm text-text-secondary">
            {sessionError ??
              "We could not verify your session because the backend server is unavailable."}
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button
              onClick={() => void refreshUser()}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Retry connection
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                logout();
                router.replace("/login");
              }}
            >
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (status !== "authenticated" || !user) {
    return <FullPageLoader label="Redirecting to sign in..." />;
  }

  return <>{children}</>;
}
