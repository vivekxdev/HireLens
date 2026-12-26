"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Building2, Calendar, Mail, ShieldCheck } from "lucide-react";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  FormField,
  Input,
  PageHeader,
} from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { authApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import { useWorkspaceOrganization } from "@/lib/auth/workspace-organization-context";
import {
  formatDateTime,
  formatRoleLabel,
  getFirstName,
  getFirstNameInitial,
} from "@/lib/utils";

const MAX_FIRST_NAME_LENGTH = 100;

export default function ProfilePage() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const { organizationName, isOrganizationLoading } =
    useWorkspaceOrganization();
  const currentFirstName = getFirstName(user);
  const [firstNameInput, setFirstNameInput] = React.useState(
    currentFirstName ?? ""
  );
  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);
  const [pendingHref, setPendingHref] = React.useState<string | null>(null);

  const isDirty = firstNameInput !== (currentFirstName ?? "");

  React.useEffect(() => {
    setFirstNameInput(currentFirstName ?? "");
  }, [currentFirstName]);

  React.useEffect(() => {
    if (!isDirty) return;
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    function handleDocumentClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#")) return;
      let nextUrl: URL;
      try {
        nextUrl = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (nextUrl.origin !== window.location.origin) return;
      if (
        nextUrl.pathname === window.location.pathname &&
        nextUrl.search === window.location.search
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setPendingHref(`${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("click", handleDocumentClick, true);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("click", handleDocumentClick, true);
    };
  }, [isDirty]);

  if (!user) return null;

  const profileLabel = currentFirstName ?? "Account";
  const profileInitial = getFirstNameInitial(currentFirstName);

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;
    setSaveError(null);
    setSaveSuccess(null);

    const trimmed = firstNameInput.trim();
    if (!trimmed) {
      setFieldError("First name is required.");
      return;
    }
    if (trimmed.length > MAX_FIRST_NAME_LENGTH) {
      setFieldError(`First name must be ${MAX_FIRST_NAME_LENGTH} characters or fewer.`);
      return;
    }

    setFieldError(null);
    setIsSaving(true);
    try {
      await authApi.updateProfile({ first_name: trimmed });
      await refreshUser();
      setSaveSuccess("Profile updated.");
    } catch (error) {
      setSaveError(
        getReadableErrorMessage(
          error,
          "Unable to update your profile right now."
        )
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Organization"
        title="My Profile"
        description="Manage your display name and review your authenticated HireLens account details."
      />

      <Card className="max-w-2xl">
        <CardHeader>
          <div className="flex items-center gap-3.5">
            <span
              aria-hidden="true"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-200"
            >
              {profileInitial}
            </span>
            <div className="min-w-0">
              <CardTitle>{profileLabel}</CardTitle>
              <CardDescription className="truncate">{user.email}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <form onSubmit={handleSave} noValidate className="space-y-4">
            {saveSuccess ? (
              <Alert variant="success" onDismiss={() => setSaveSuccess(null)}>
                {saveSuccess}
              </Alert>
            ) : null}
            {saveError ? (
              <Alert variant="danger" onDismiss={() => setSaveError(null)}>
                {saveError}
              </Alert>
            ) : null}
            <FormField
              label="First name"
              htmlFor="profile-first-name"
              required
              hint="Shown in your dashboard welcome message, sidebar, and header."
              error={fieldError ?? undefined}
            >
              <Input
                id="profile-first-name"
                name="first_name"
                type="text"
                autoComplete="given-name"
                placeholder="Enter your first name"
                maxLength={MAX_FIRST_NAME_LENGTH}
                value={firstNameInput}
                onChange={(e) => {
                  setFirstNameInput(e.target.value);
                  if (fieldError) setFieldError(null);
                  if (saveSuccess) setSaveSuccess(null);
                  if (saveError) setSaveError(null);
                }}
                hasError={Boolean(fieldError)}
                disabled={isSaving}
              />
            </FormField>
            <Button type="submit" size="sm" isLoading={isSaving}>
              {isSaving ? "Saving..." : "Save changes"}
            </Button>
          </form>

          <dl className="divide-y divide-border-subtle/80 border-t border-border-subtle/80 pt-2 text-sm">
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                <Mail className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                Work email
              </dt>
              <dd className="break-all font-medium text-text-primary">
                {user.email}
              </dd>
            </div>
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                <ShieldCheck className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                Role
              </dt>
              <dd className="font-medium text-text-primary">
                {formatRoleLabel(user.role)}
              </dd>
            </div>
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                <Building2 className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                Organization
              </dt>
              <dd className="font-medium text-text-primary">
                {isOrganizationLoading
                  ? "Loading..."
                  : organizationName ?? "Unavailable"}
              </dd>
            </div>
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
                <Calendar className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
                Member since
              </dt>
              <dd className="font-medium text-text-primary">
                {formatDateTime(user.created_at)}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={pendingHref !== null}
        title="Discard unsaved changes?"
        description="Your profile changes haven't been saved yet. Leaving this page will discard them."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="danger"
        onCancel={() => setPendingHref(null)}
        onConfirm={() => {
          const href = pendingHref;
          setPendingHref(null);
          if (href) router.push(href);
        }}
      />
    </div>
  );
}
