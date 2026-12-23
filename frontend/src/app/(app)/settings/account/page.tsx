"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Calendar,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  LogOut,
  Mail,
  MonitorSmartphone,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
} from "@/components/ui";
import { ChangePasswordForm } from "@/components/account/change-password-form";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { authApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import type { AccountRead, UserSessionRead } from "@/lib/types/api";
import { cn, formatDateTime, formatRoleLabel } from "@/lib/utils";

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function AccountDetailsSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading account details"
      className="space-y-5"
    >
      <span className="sr-only">Loading account details...</span>
      {Array.from({ length: 5 }).map((_, index) => (
        <div
          key={index}
          className="flex flex-col gap-2 border-b border-border-subtle/70 pb-4 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
        >
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-4 w-44" />
        </div>
      ))}
    </div>
  );
}

function SessionsSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading active sessions"
      className="space-y-5"
    >
      <span className="sr-only">Loading active sessions...</span>
      {Array.from({ length: 2 }).map((_, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 rounded-[var(--radius-control)] border border-border-subtle p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-72 max-w-full" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
          <Skeleton className="h-8 w-20" />
        </div>
      ))}
    </div>
  );
}

export default function AccountSettingsPage() {
  const router = useRouter();
  const { logout } = useAuth();
  const [account, setAccount] = React.useState<AccountRead | null>(null);
  const [isLoadingAccount, setIsLoadingAccount] = React.useState(true);
  const [accountError, setAccountError] = React.useState<string | null>(null);
  const [sessions, setSessions] = React.useState<UserSessionRead[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = React.useState(true);
  const [sessionsError, setSessionsError] = React.useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = React.useState<string | null>(
    null
  );
  const [sessionToRevoke, setSessionToRevoke] =
    React.useState<UserSessionRead | null>(null);
  const [isRevoking, setIsRevoking] = React.useState(false);
  const [revokeError, setRevokeError] = React.useState<string | null>(null);
  const [logoutAllOpen, setLogoutAllOpen] = React.useState(false);
  const [isLoggingOutAll, setIsLoggingOutAll] = React.useState(false);
  const [logoutAllError, setLogoutAllError] = React.useState<string | null>(
    null
  );
  const revokingRef = React.useRef(false);
  const loggingOutAllRef = React.useRef(false);

  const loadAccount = React.useCallback(async (signal?: AbortSignal) => {
    setIsLoadingAccount(true);
    setAccountError(null);
    try {
      const data = await authApi.account(signal);
      if (!signal?.aborted) setAccount(data);
    } catch (error) {
      if (isAbortError(error)) return;
      setAccountError(
        getReadableErrorMessage(
          error,
          "Unable to load your account details. Please try again."
        )
      );
    } finally {
      if (!signal?.aborted) setIsLoadingAccount(false);
    }
  }, []);

  const loadSessions = React.useCallback(async (signal?: AbortSignal) => {
    setIsLoadingSessions(true);
    setSessionsError(null);
    try {
      const data = await authApi.sessions(signal);
      if (!signal?.aborted) setSessions(data);
    } catch (error) {
      if (isAbortError(error)) return;
      setSessionsError(
        getReadableErrorMessage(
          error,
          "Unable to load active sessions. Please try again."
        )
      );
    } finally {
      if (!signal?.aborted) setIsLoadingSessions(false);
    }
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    void loadAccount(controller.signal);
    void loadSessions(controller.signal);
    return () => controller.abort();
  }, [loadAccount, loadSessions]);

  function openRevokeDialog(session: UserSessionRead) {
    setRevokeError(null);
    setSessionNotice(null);
    setSessionToRevoke(session);
  }

  function closeRevokeDialog() {
    if (revokingRef.current) return;
    setSessionToRevoke(null);
    setRevokeError(null);
  }

  async function handleConfirmRevoke() {
    if (!sessionToRevoke || revokingRef.current) return;
    const target = sessionToRevoke;
    revokingRef.current = true;
    setIsRevoking(true);
    setRevokeError(null);
    try {
      await authApi.revokeSession(target.id);
      setSessionToRevoke(null);
      if (target.is_current) {
        logout({ revokeServer: false });
        router.replace("/login");
        return;
      }
      setSessions((previous) =>
        previous.filter((session) => session.id !== target.id)
      );
      setSessionNotice("Session revoked. That device has been signed out.");
    } catch (error) {
      setRevokeError(
        getReadableErrorMessage(
          error,
          "Unable to revoke this session. Please try again."
        )
      );
    } finally {
      revokingRef.current = false;
      setIsRevoking(false);
    }
  }

  function openLogoutAllDialog() {
    setLogoutAllError(null);
    setLogoutAllOpen(true);
  }

  function closeLogoutAllDialog() {
    if (loggingOutAllRef.current) return;
    setLogoutAllOpen(false);
    setLogoutAllError(null);
  }

  async function handleConfirmLogoutAll() {
    if (loggingOutAllRef.current) return;
    loggingOutAllRef.current = true;
    setIsLoggingOutAll(true);
    setLogoutAllError(null);
    try {
      await authApi.logoutAll();
      setLogoutAllOpen(false);
      logout({ revokeServer: false });
      router.replace("/login");
    } catch (error) {
      setLogoutAllError(
        getReadableErrorMessage(
          error,
          "Unable to sign out of all sessions. Please try again."
        )
      );
    } finally {
      loggingOutAllRef.current = false;
      setIsLoggingOutAll(false);
    }
  }

  const isSessionActionBusy = isRevoking || isLoggingOutAll;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Organization"
        title="Account Settings"
        description="Review your account details, change your password, and manage the sessions signed in to your account."
      />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Account information</CardTitle>
            <CardDescription>
              Your identity and organization membership for this HireLens
              workspace.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoadingAccount ? (
              <AccountDetailsSkeleton />
            ) : accountError ? (
              <ErrorState
                title="Unable to load account"
                description={accountError}
                onRetry={() => void loadAccount()}
              />
            ) : account ? (
              <dl className="divide-y divide-border-subtle/80 text-sm">
                <div className="flex flex-col gap-1 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
                  <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                    <Mail
                      className="h-3.5 w-3.5 text-text-muted"
                      aria-hidden="true"
                    />
                    Work email
                  </dt>
                  <dd className="break-all font-medium text-text-primary">
                    {account.email}
                  </dd>
                </div>
                <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                    <ShieldCheck
                      className="h-3.5 w-3.5 text-text-muted"
                      aria-hidden="true"
                    />
                    Role
                  </dt>
                  <dd>
                    <Badge
                      size="sm"
                      variant={account.role === "admin" ? "brand" : "neutral"}
                    >
                      {formatRoleLabel(account.role)}
                    </Badge>
                  </dd>
                </div>
                <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                    <Building2
                      className="h-3.5 w-3.5 text-text-muted"
                      aria-hidden="true"
                    />
                    Organization
                  </dt>
                  <dd className="font-medium text-text-primary">
                    {account.organization.name}
                  </dd>
                </div>
                <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                    <Fingerprint
                      className="h-3.5 w-3.5 text-text-muted"
                      aria-hidden="true"
                    />
                    User ID
                  </dt>
                  <dd className="break-all font-mono text-xs text-text-body">
                    {account.id}
                  </dd>
                </div>
                <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                    {account.email_verified ? (
                      <CheckCircle2
                        className="h-3.5 w-3.5 text-success-600"
                        aria-hidden="true"
                      />
                    ) : (
                      <XCircle
                        className="h-3.5 w-3.5 text-warning-600"
                        aria-hidden="true"
                      />
                    )}
                    Email verification
                  </dt>
                  <dd className="flex flex-col gap-1 sm:items-end">
                    <Badge
                      size="sm"
                      variant={account.email_verified ? "success" : "warning"}
                    >
                      {account.email_verified ? "Verified" : "Not verified"}
                    </Badge>
                    {account.email_verified_at ? (
                      <span className="text-xs text-text-secondary">
                        {formatDateTime(account.email_verified_at)}
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div className="flex flex-col gap-1 py-3 pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                    <Calendar
                      className="h-3.5 w-3.5 text-text-muted"
                      aria-hidden="true"
                    />
                    Member since
                  </dt>
                  <dd className="font-medium text-text-primary">
                    {formatDateTime(account.created_at)}
                  </dd>
                </div>
              </dl>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200">
                <KeyRound className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <CardTitle>Change password</CardTitle>
                <CardDescription>
                  Choose a new password of at least 8 characters. Changing your
                  password signs out all your other active sessions.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm
              onPasswordChanged={() => loadSessions()}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardTitle>Active sessions</CardTitle>
              <CardDescription>
                Sessions currently authorized to access your account. Revoke
                any session you no longer recognize or use.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadSessions()}
                disabled={isLoadingSessions || isSessionActionBusy}
                leftIcon={
                  <RefreshCw
                    className={cn(
                      "h-3.5 w-3.5",
                      isLoadingSessions && "animate-spin"
                    )}
                    aria-hidden="true"
                  />
                }
              >
                Refresh
              </Button>
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={openLogoutAllDialog}
                disabled={isLoadingSessions || isSessionActionBusy}
                leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Sign out all
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {sessionNotice ? (
            <Alert
              variant="success"
              title="Session revoked"
              onDismiss={() => setSessionNotice(null)}
            >
              {sessionNotice}
            </Alert>
          ) : null}

          {isLoadingSessions ? (
            <SessionsSkeleton />
          ) : sessionsError ? (
            <ErrorState
              title="Unable to load sessions"
              description={sessionsError}
              onRetry={() => void loadSessions()}
            />
          ) : sessions.length === 0 ? (
            <EmptyState
              icon={
                <MonitorSmartphone
                  className="h-5 w-5"
                  aria-hidden="true"
                />
              }
              title="No active sessions"
              description="There are no tracked sessions for your account right now. Sign in again to start a new tracked session."
            />
          ) : (
            <ul
              aria-label="Active sessions"
              className="space-y-3"
            >
              {sessions.map((session) => (
                <li
                  key={session.id}
                  className="flex flex-col gap-4 rounded-[var(--radius-control)] border border-border-subtle bg-surface px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold tracking-[-0.01em] text-text-primary">
                        {session.is_current ? "This session" : "Active session"}
                      </span>
                      {session.is_current ? (
                        <Badge variant="success" size="sm" dot>
                          Current session
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-xs leading-relaxed text-text-secondary">
                      Created {formatDateTime(session.created_at)}
                      <span aria-hidden="true"> · </span>
                      Last active {formatDateTime(session.last_used_at)}
                      <span aria-hidden="true"> · </span>
                      Expires {formatDateTime(session.expires_at)}
                    </p>
                    <p className="break-all font-mono text-[11px] text-text-muted">
                      Session ID: {session.id}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openRevokeDialog(session)}
                    disabled={isSessionActionBusy}
                    leftIcon={<LogOut className="h-3.5 w-3.5" aria-hidden="true" />}
                    aria-label={
                      session.is_current
                        ? "Revoke current session"
                        : `Revoke session ${session.id}`
                    }
                  >
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(sessionToRevoke)}
        title={
          sessionToRevoke?.is_current
            ? "Sign out this session?"
            : "Revoke session?"
        }
        description={
          sessionToRevoke?.is_current
            ? "This is your current session. Revoking it will sign you out immediately and return you to the login page."
            : "This will immediately sign out the selected session. That device will need to sign in again to access HireLens."
        }
        confirmLabel={
          sessionToRevoke?.is_current ? "Sign out" : "Revoke session"
        }
        variant="danger"
        isLoading={isRevoking}
        error={revokeError}
        onCancel={closeRevokeDialog}
        onConfirm={() => void handleConfirmRevoke()}
      />

      <ConfirmDialog
        open={logoutAllOpen}
        title="Sign out of all sessions?"
        description="This will sign out every active session for your account, including this one. You will need to sign in again to access HireLens."
        confirmLabel="Sign out all sessions"
        variant="danger"
        isLoading={isLoggingOutAll}
        error={logoutAllError}
        onCancel={closeLogoutAllDialog}
        onConfirm={() => void handleConfirmLogoutAll()}
      />
    </div>
  );
}
