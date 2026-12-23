"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Alert, Button, FormField, Input } from "@/components/ui";
import { PasswordInput } from "@/components/auth/password-input";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { authApi } from "@/lib/api/services";
import { safeRedirectPath } from "@/lib/utils";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_PATTERN = /^\d{6}$/;
const CODE_LENGTH = 6;
const MIN_PASSWORD_LENGTH = 8;
const DEFAULT_RESET_SUCCESS_MESSAGE =
  "Password reset successfully. You can now sign in with your new password.";

interface ResetPasswordFieldErrors {
  email?: string;
  code?: string;
  newPassword?: string;
  confirmPassword?: string;
}

export function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawNext = searchParams.get("next");
  const nextPath = safeRedirectPath(rawNext);
  const preserveNext =
    rawNext !== null && rawNext.trim().length > 0 && nextPath !== "/dashboard";
  const signInHref = preserveNext
    ? `/login?next=${encodeURIComponent(nextPath)}`
    : "/login";

  const prefilledEmail = searchParams.get("email") ?? "";

  const [email, setEmail] = React.useState(prefilledEmail);
  const [code, setCode] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [fieldErrors, setFieldErrors] =
    React.useState<ResetPasswordFieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isComplete, setIsComplete] = React.useState(false);
  const submittingRef = React.useRef(false);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const codeRef = React.useRef<HTMLInputElement>(null);
  const newPasswordRef = React.useRef<HTMLInputElement>(null);
  const confirmPasswordRef = React.useRef<HTMLInputElement>(null);

  const formDisabled = isSubmitting || isComplete;

  function focusFirstError(errors: ResetPasswordFieldErrors) {
    if (errors.email) {
      emailRef.current?.focus();
    } else if (errors.code) {
      codeRef.current?.focus();
    } else if (errors.newPassword) {
      newPasswordRef.current?.focus();
    } else if (errors.confirmPassword) {
      confirmPasswordRef.current?.focus();
    }
  }

  function validate(): boolean {
    const errors: ResetPasswordFieldErrors = {};
    const trimmedEmail = email.trim();
    const trimmedCode = code.trim();

    if (!trimmedEmail) {
      errors.email = "Email address is required.";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      errors.email = "Enter a valid email address.";
    }

    if (!trimmedCode) {
      errors.code = "Reset code is required.";
    } else if (!CODE_PATTERN.test(trimmedCode)) {
      errors.code = "Enter the 6-digit reset code.";
    }

    if (!newPassword) {
      errors.newPassword = "New password is required.";
    } else if (newPassword.length < MIN_PASSWORD_LENGTH) {
      errors.newPassword = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    }

    if (!confirmPassword) {
      errors.confirmPassword = "Confirm your new password.";
    } else if (confirmPassword !== newPassword) {
      errors.confirmPassword = "Passwords do not match.";
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      focusFirstError(errors);
      return false;
    }
    return true;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || isComplete) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    if (!validate()) return;

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = code.trim();

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const response = await authApi.resetPassword({
        email: normalizedEmail,
        code: normalizedCode,
        new_password: newPassword,
      });
      setIsComplete(true);
      setNewPassword("");
      setConfirmPassword("");
      setSubmitSuccess(response?.message || DEFAULT_RESET_SUCCESS_MESSAGE);
      const query = new URLSearchParams();
      query.set("reset", "1");
      query.set("email", normalizedEmail);
      if (preserveNext) query.set("next", nextPath);
      router.replace(`/login?${query.toString()}`);
    } catch (error) {
      setSubmitError(
        getReadableErrorMessage(
          error,
          "Unable to reset your password. Please try again."
        )
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
          Account recovery
        </p>
        <h1 className="text-2xl font-bold tracking-[-0.025em] text-text-primary sm:text-3xl">
          Set a new password
        </h1>
        <p className="text-sm leading-relaxed text-text-secondary">
          Enter the 6-digit code from your email, then choose a new password
          for your HireLens account.
        </p>
      </div>

      <div className="rounded-[var(--radius-dialog)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)] sm:p-7">
        <div className="space-y-4">
          {isComplete && submitSuccess ? (
            <Alert variant="success" title="Password reset">
              {submitSuccess}
            </Alert>
          ) : null}

          {submitError ? (
            <Alert variant="danger" onDismiss={() => setSubmitError(null)}>
              {submitError}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <FormField
              label="Work email"
              htmlFor="reset-email"
              required
              error={fieldErrors.email}
            >
              <Input
                ref={emailRef}
                id="reset-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      email: undefined,
                    }));
                  }
                  if (submitError) setSubmitError(null);
                }}
                hasError={Boolean(fieldErrors.email)}
                aria-describedby={
                  fieldErrors.email ? "reset-email-error" : undefined
                }
                disabled={formDisabled}
              />
            </FormField>

            <FormField
              label="Reset code"
              htmlFor="reset-code"
              required
              hint="Enter the 6-digit code from your email. Codes expire after 10 minutes."
              error={fieldErrors.code}
            >
              <Input
                ref={codeRef}
                id="reset-code"
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={CODE_LENGTH}
                placeholder="000000"
                value={code}
                onChange={(event) => {
                  const digits = event.target.value
                    .replace(/\D/g, "")
                    .slice(0, CODE_LENGTH);
                  setCode(digits);
                  if (fieldErrors.code) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      code: undefined,
                    }));
                  }
                  if (submitError) setSubmitError(null);
                }}
                hasError={Boolean(fieldErrors.code)}
                aria-describedby={
                  fieldErrors.code ? "reset-code-error" : "reset-code-hint"
                }
                className="text-center font-mono text-lg tracking-[0.35em]"
                disabled={formDisabled}
              />
            </FormField>

            <FormField
              label="New password"
              htmlFor="reset-password"
              required
              hint={`Must be at least ${MIN_PASSWORD_LENGTH} characters.`}
              error={fieldErrors.newPassword}
            >
              <PasswordInput
                ref={newPasswordRef}
                id="reset-password"
                name="new_password"
                autoComplete="new-password"
                placeholder="Create a strong password"
                value={newPassword}
                onChange={(event) => {
                  setNewPassword(event.target.value);
                  if (fieldErrors.newPassword) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      newPassword: undefined,
                    }));
                  }
                  if (submitError) setSubmitError(null);
                }}
                hasError={Boolean(fieldErrors.newPassword)}
                aria-describedby={
                  fieldErrors.newPassword
                    ? "reset-password-error"
                    : "reset-password-hint"
                }
                disabled={formDisabled}
                showLabel="Show new password"
                hideLabel="Hide new password"
              />
            </FormField>

            <FormField
              label="Confirm new password"
              htmlFor="reset-confirm-password"
              required
              error={fieldErrors.confirmPassword}
            >
              <PasswordInput
                ref={confirmPasswordRef}
                id="reset-confirm-password"
                name="confirm_password"
                autoComplete="new-password"
                placeholder="Re-enter your new password"
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value);
                  if (fieldErrors.confirmPassword) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      confirmPassword: undefined,
                    }));
                  }
                  if (submitError) setSubmitError(null);
                }}
                hasError={Boolean(fieldErrors.confirmPassword)}
                aria-describedby={
                  fieldErrors.confirmPassword
                    ? "reset-confirm-password-error"
                    : undefined
                }
                disabled={formDisabled}
                showLabel="Show password confirmation"
                hideLabel="Hide password confirmation"
              />
            </FormField>

            <Button
              type="submit"
              className="w-full"
              size="lg"
              isLoading={isSubmitting}
              disabled={isComplete}
              rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              {isSubmitting ? "Resetting password..." : "Reset password"}
            </Button>
          </form>
        </div>
      </div>

      <p className="text-center text-sm text-text-secondary">
        Remembered your password?{" "}
        <Link
          href={signInHref}
          className="font-semibold text-brand-600 transition-colors duration-[var(--hl-duration-fast)] hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          Back to sign in
        </Link>
      </p>
    </div>
  );
}
