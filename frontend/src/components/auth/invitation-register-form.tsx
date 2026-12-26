"use client";

import * as React from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, CheckCircle2, MailX, UserCheck } from "lucide-react";
import { PasswordInput } from "@/components/auth/password-input";
import {
  Alert,
  Button,
  buttonVariants,
  ConfirmDialog,
  FormField,
  Input,
} from "@/components/ui";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { usersApi } from "@/lib/api/services";
import type { UserRead } from "@/lib/types/api";
import { cn, formatRoleLabel } from "@/lib/utils";

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const MAX_FIRST_NAME_LENGTH = 100;

interface InvitationFieldErrors {
  firstName?: string;
  password?: string;
  confirmPassword?: string;
}

function getPasswordLevel(password: string): 0 | 1 | 2 | 3 {
  if (!password) return 0;
  if (password.length < MIN_PASSWORD_LENGTH) return 1;
  const hasVariety =
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    (/\d/.test(password) || /[^A-Za-z0-9]/.test(password));
  if (password.length >= 12 && hasVariety) return 3;
  return 2;
}

function safeInvitationError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 400) {
      return "This invitation link is invalid, expired, revoked, or has already been used.";
    }
    if (error.status === 409) {
      return "An account with this invited email already exists. Please sign in instead.";
    }
    if (error.status === 429) {
      return "Too many invitation attempts. Please wait a few minutes and try again.";
    }
  }
  return getReadableErrorMessage(error, fallback);
}

export interface InvitationRegisterFormProps {
  token: string;
}

export function InvitationRegisterForm({ token }: InvitationRegisterFormProps) {
  const [firstName, setFirstName] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");

  const [fieldErrors, setFieldErrors] = React.useState<InvitationFieldErrors>(
    {}
  );
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isDeclining, setIsDeclining] = React.useState(false);
  const [declineDialogOpen, setDeclineDialogOpen] = React.useState(false);
  const [acceptedUser, setAcceptedUser] = React.useState<UserRead | null>(null);
  const [declined, setDeclined] = React.useState(false);

  const submittingRef = React.useRef(false);
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const confirmPasswordRef = React.useRef<HTMLInputElement>(null);

  const passwordLevel = getPasswordLevel(password);
  const trimmedToken = token.trim();

  function validate(): boolean {
    const errors: InvitationFieldErrors = {};
    const trimmedFirstName = firstName.trim();

    if (trimmedFirstName.length > MAX_FIRST_NAME_LENGTH) {
      errors.firstName = `First name must be ${MAX_FIRST_NAME_LENGTH} characters or fewer.`;
    }
    if (!password) {
      errors.password = "Password is required.";
    } else if (password.length < MIN_PASSWORD_LENGTH) {
      errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    } else if (password.length > MAX_PASSWORD_LENGTH) {
      errors.password = `Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`;
    }
    if (!confirmPassword) {
      errors.confirmPassword = "Confirm your password.";
    } else if (confirmPassword !== password) {
      errors.confirmPassword = "Passwords do not match.";
    }

    setFieldErrors(errors);
    if (errors.password) {
      passwordRef.current?.focus();
    } else if (errors.confirmPassword) {
      confirmPasswordRef.current?.focus();
    }
    return Object.keys(errors).length === 0;
  }

  async function handleAccept(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    setSubmitError(null);
    if (trimmedToken.length < 20) {
      setSubmitError(
        "This invitation link is incomplete or invalid. Check your email for the full link."
      );
      return;
    }
    if (!validate()) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const trimmedFirstName = firstName.trim();
      const created = await usersApi.acceptInvitation({
        token: trimmedToken,
        ...(trimmedFirstName ? { first_name: trimmedFirstName } : {}),
        password,
      });
      setAcceptedUser(created);
    } catch (error) {
      setSubmitError(
        safeInvitationError(
          error,
          "Unable to accept this invitation. Please try again."
        )
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleDecline() {
    if (submittingRef.current) return;
    setSubmitError(null);
    if (trimmedToken.length < 20) {
      setDeclineDialogOpen(false);
      setSubmitError(
        "This invitation link is incomplete or invalid. Check your email for the full link."
      );
      return;
    }

    submittingRef.current = true;
    setIsDeclining(true);
    try {
      await usersApi.rejectInvitation({ token: trimmedToken });
      setDeclineDialogOpen(false);
      setDeclined(true);
    } catch (error) {
      setDeclineDialogOpen(false);
      setSubmitError(
        safeInvitationError(
          error,
          "Unable to decline this invitation. Please try again."
        )
      );
    } finally {
      submittingRef.current = false;
      setIsDeclining(false);
    }
  }

  if (acceptedUser) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24 }}
        className="space-y-5 text-center"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success-50 text-success-600 ring-1 ring-inset ring-success-200">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-text-primary">
            You&apos;re all set
          </h1>
          <p className="text-sm text-text-secondary">
            Your {formatRoleLabel(acceptedUser.role)} account for{" "}
            <strong className="font-medium text-text-primary">
              {acceptedUser.email}
            </strong>{" "}
            is active and verified. Sign in to join your team workspace.
          </p>
        </div>
        <Link
          href={`/login?email=${encodeURIComponent(acceptedUser.email)}`}
          className={buttonVariants({ size: "lg", className: "w-full" })}
        >
          Sign in to workspace
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </motion.div>
    );
  }

  if (declined) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24 }}
        className="space-y-5 text-center"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface-muted text-text-secondary ring-1 ring-inset ring-border-subtle">
          <MailX className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-text-primary">
            Invitation declined
          </h1>
          <p className="text-sm text-text-secondary">
            You declined this team invitation. No account was created and the
            link is no longer active.
          </p>
        </div>
        <Link
          href="/login"
          className={buttonVariants({
            variant: "outline",
            size: "lg",
            className: "w-full",
          })}
        >
          Return to sign in
        </Link>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      <div className="space-y-1.5 text-center">
        <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
          <UserCheck className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-text-primary">
          Accept team invitation
        </h1>
        <p className="text-sm text-text-secondary">
          Set your password to join your organization&apos;s workspace. No new
          organization will be created.
        </p>
      </div>

      <div className="space-y-4">
        {submitError ? (
          <Alert variant="danger" onDismiss={() => setSubmitError(null)}>
            {submitError}
          </Alert>
        ) : null}

        <form onSubmit={handleAccept} noValidate className="space-y-4">
          <FormField
            label="First name"
            htmlFor="invite-accept-first-name"
            hint="Optional. Overrides the name provided by your admin."
            error={fieldErrors.firstName}
          >
            <Input
              id="invite-accept-first-name"
              name="first_name"
              type="text"
              autoComplete="given-name"
              placeholder="Neha"
              maxLength={MAX_FIRST_NAME_LENGTH}
              value={firstName}
              onChange={(e) => {
                setFirstName(e.target.value);
                if (fieldErrors.firstName) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    firstName: undefined,
                  }));
                }
                if (submitError) setSubmitError(null);
              }}
              hasError={Boolean(fieldErrors.firstName)}
              disabled={isSubmitting || isDeclining}
            />
          </FormField>

          <FormField
            label="Create password"
            htmlFor="invite-accept-password"
            required
            hint={`Must be ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} characters.`}
            error={fieldErrors.password}
          >
            <PasswordInput
              ref={passwordRef}
              id="invite-accept-password"
              name="password"
              autoComplete="new-password"
              placeholder="Create a strong password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    password: undefined,
                  }));
                }
                if (submitError) setSubmitError(null);
              }}
              hasError={Boolean(fieldErrors.password)}
              disabled={isSubmitting || isDeclining}
            />
            {password.length > 0 ? (
              <div
                aria-hidden="true"
                className="mt-2 grid grid-cols-3 gap-1.5"
              >
                {[1, 2, 3].map((step) => (
                  <span
                    key={step}
                    className={cn(
                      "h-1 rounded-full transition-colors duration-200",
                      passwordLevel >= step
                        ? passwordLevel === 1
                          ? "bg-danger-500"
                          : passwordLevel === 2
                            ? "bg-warning-500"
                            : "bg-success-600"
                        : "bg-surface-muted"
                    )}
                  />
                ))}
              </div>
            ) : null}
          </FormField>

          <FormField
            label="Confirm password"
            htmlFor="invite-accept-confirm-password"
            required
            error={fieldErrors.confirmPassword}
          >
            <PasswordInput
              ref={confirmPasswordRef}
              id="invite-accept-confirm-password"
              name="confirm_password"
              autoComplete="new-password"
              placeholder="Re-enter your password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (fieldErrors.confirmPassword) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    confirmPassword: undefined,
                  }));
                }
                if (submitError) setSubmitError(null);
              }}
              hasError={Boolean(fieldErrors.confirmPassword)}
              disabled={isSubmitting || isDeclining}
              showLabel="Show password confirmation"
              hideLabel="Hide password confirmation"
            />
          </FormField>

          <Button
            type="submit"
            className="w-full"
            size="lg"
            isLoading={isSubmitting}
            disabled={isDeclining}
            rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            {isSubmitting ? "Joining workspace..." : "Accept invitation"}
          </Button>
        </form>

        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={isSubmitting || isDeclining}
          onClick={() => setDeclineDialogOpen(true)}
        >
          Decline invitation
        </Button>
      </div>

      <div className="border-t border-border-subtle pt-5 text-center text-[13px] text-text-secondary">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-semibold text-brand-600 transition-colors hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          Sign in
        </Link>
      </div>

      <ConfirmDialog
        open={declineDialogOpen}
        onCancel={() => setDeclineDialogOpen(false)}
        title="Decline invitation?"
        description="This permanently invalidates the invitation link. You will need a new invite from the workspace admin to join later."
        confirmLabel="Decline invitation"
        variant="danger"
        isLoading={isDeclining}
        onConfirm={() => void handleDecline()}
      />
    </motion.div>
  );
}
