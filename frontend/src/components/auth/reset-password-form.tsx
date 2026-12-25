"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { Alert, Button, FormField, Input } from "@/components/ui";
import { PasswordInput } from "@/components/auth/password-input";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { authApi } from "@/lib/api/services";
import { cn, safeRedirectPath } from "@/lib/utils";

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
  const [codeFocused, setCodeFocused] = React.useState(false);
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
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      <div className="flex flex-col items-center space-y-2 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full border border-brand-100 bg-brand-50 text-brand-600">
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="pt-1 text-[22px] font-semibold tracking-[-0.025em] text-text-primary">
          Set a new password
        </h1>
        <p className="text-sm leading-relaxed text-text-secondary">
          Enter your 6-digit recovery code and choose a new password.
        </p>
      </div>

      <div className="space-y-4">
        {isComplete && submitSuccess ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="success" title="Password reset">
              {submitSuccess}
            </Alert>
          </motion.div>
        ) : null}

        {submitError ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="danger" onDismiss={() => setSubmitError(null)}>
              {submitError}
            </Alert>
          </motion.div>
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
            hint="Codes expire after 10 minutes."
            error={fieldErrors.code}
          >
            <div className="relative">
              <div
                aria-hidden="true"
                className="pointer-events-none grid grid-cols-6 gap-2"
              >
                {Array.from({ length: CODE_LENGTH }).map((_, index) => {
                  const digit = code[index] ?? "";
                  const isActiveSlot =
                    codeFocused &&
                    !formDisabled &&
                    (index === code.length ||
                      (code.length === CODE_LENGTH &&
                        index === CODE_LENGTH - 1));
                  return (
                    <span
                      key={index}
                      className={cn(
                        "flex h-12 items-center justify-center rounded-[var(--radius-control)] border bg-surface font-mono text-lg font-semibold text-text-primary shadow-[var(--shadow-xs)] transition-all duration-150 tabular-nums",
                        fieldErrors.code
                          ? "border-danger-400"
                          : isActiveSlot
                            ? "border-border-focus ring-4 ring-[var(--hl-ring-brand)]"
                            : digit
                              ? "border-slate-300"
                              : "border-border-subtle",
                        formDisabled && "bg-surface-subtle text-text-secondary"
                      )}
                    >
                      {digit}
                    </span>
                  );
                })}
              </div>
              <input
                ref={codeRef}
                id="reset-code"
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={CODE_LENGTH}
                value={code}
                onFocus={() => setCodeFocused(true)}
                onBlur={() => setCodeFocused(false)}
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
                aria-invalid={Boolean(fieldErrors.code) || undefined}
                aria-describedby={
                  fieldErrors.code ? "reset-code-error" : "reset-code-hint"
                }
                disabled={formDisabled}
                className="absolute inset-0 h-12 w-full cursor-text bg-transparent text-transparent caret-transparent focus:outline-none disabled:cursor-not-allowed"
              />
            </div>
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

      <div className="border-t border-border-subtle pt-5 text-center text-[13px] text-text-secondary">
        Remembered your password?{" "}
        <Link
          href={signInHref}
          className="font-semibold text-brand-600 transition-colors duration-[var(--hl-duration-fast)] hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          Back to sign in
        </Link>
      </div>
    </motion.div>
  );
}
