"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Alert, Button, FormField, Input } from "@/components/ui";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { authApi } from "@/lib/api/services";
import { safeRedirectPath } from "@/lib/utils";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_PATTERN = /^\d{6}$/;
const CODE_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 60;
const DEFAULT_RESEND_MESSAGE =
  "If that email address requires verification, a new code has been sent.";

interface VerifyEmailFieldErrors {
  email?: string;
  code?: string;
}

export function VerifyEmailForm() {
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
  const [fieldErrors, setFieldErrors] =
    React.useState<VerifyEmailFieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = React.useState<string | null>(null);
  const [resendError, setResendError] = React.useState<string | null>(null);
  const [resendSuccess, setResendSuccess] = React.useState<string | null>(
    null
  );
  const [cooldownRemaining, setCooldownRemaining] = React.useState(0);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isResending, setIsResending] = React.useState(false);
  const [isVerified, setIsVerified] = React.useState(false);

  const submittingRef = React.useRef(false);
  const resendingRef = React.useRef(false);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const codeRef = React.useRef<HTMLInputElement>(null);

  const formDisabled = isSubmitting || isResending || isVerified;
  const resendDisabled =
    isSubmitting ||
    isResending ||
    isVerified ||
    cooldownRemaining > 0;

  React.useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timeoutId = window.setTimeout(() => {
      setCooldownRemaining((remaining) => Math.max(0, remaining - 1));
    }, 1000);
    return () => window.clearTimeout(timeoutId);
  }, [cooldownRemaining]);

  function validateEmailField(): boolean {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setFieldErrors((prev) => ({
        ...prev,
        email: "Email address is required.",
      }));
      emailRef.current?.focus();
      return false;
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setFieldErrors((prev) => ({
        ...prev,
        email: "Enter a valid email address.",
      }));
      emailRef.current?.focus();
      return false;
    }
    return true;
  }

  function validate(): boolean {
    const errors: VerifyEmailFieldErrors = {};
    const trimmedEmail = email.trim();
    const trimmedCode = code.trim();

    if (!trimmedEmail) {
      errors.email = "Email address is required.";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      errors.email = "Enter a valid email address.";
    }

    if (!trimmedCode) {
      errors.code = "Verification code is required.";
    } else if (!CODE_PATTERN.test(trimmedCode)) {
      errors.code = "Enter the 6-digit verification code.";
    }

    setFieldErrors(errors);

    if (errors.email) {
      emailRef.current?.focus();
      return false;
    }
    if (errors.code) {
      codeRef.current?.focus();
      return false;
    }
    return true;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || resendingRef.current || isVerified) return;
    setSubmitError(null);
    setResendError(null);
    setResendSuccess(null);
    if (!validate()) return;

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = code.trim();

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const response = await authApi.verifyEmail({
        email: normalizedEmail,
        code: normalizedCode,
      });
      setIsVerified(true);
      setSubmitSuccess(
        response?.message ||
          "Email verified successfully. You can now sign in."
      );
      const query = new URLSearchParams();
      query.set("verified", "1");
      query.set("email", normalizedEmail);
      if (preserveNext) query.set("next", nextPath);
      router.replace(`/login?${query.toString()}`);
    } catch (error) {
      setSubmitError(
        getReadableErrorMessage(
          error,
          "Unable to verify your email. Please try again."
        )
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleResend() {
    if (
      resendingRef.current ||
      submittingRef.current ||
      isVerified ||
      cooldownRemaining > 0
    ) {
      return;
    }
    setResendError(null);
    setResendSuccess(null);
    setSubmitError(null);
    if (!validateEmailField()) return;

    const normalizedEmail = email.trim().toLowerCase();

    resendingRef.current = true;
    setIsResending(true);
    try {
      const response = await authApi.resendVerification({
        email: normalizedEmail,
      });
      setResendSuccess(response?.message || DEFAULT_RESEND_MESSAGE);
      setCooldownRemaining(RESEND_COOLDOWN_SECONDS);
      setCode("");
      setFieldErrors((prev) => ({ ...prev, code: undefined }));
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        setCooldownRemaining(RESEND_COOLDOWN_SECONDS);
      }
      setResendError(
        getReadableErrorMessage(
          error,
          "Unable to resend the verification code. Please try again."
        )
      );
    } finally {
      resendingRef.current = false;
      setIsResending(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
          Email verification
        </p>
        <h1 className="text-2xl font-bold tracking-[-0.025em] text-text-primary sm:text-3xl">
          Verify your email address
        </h1>
        <p className="text-sm leading-relaxed text-text-secondary">
          We sent a 6-digit verification code to your email address. Enter it
          below to activate your organization workspace.
        </p>
      </div>

      <div className="rounded-[var(--radius-dialog)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)] sm:p-7">
        <div className="space-y-4">
          {isVerified && submitSuccess ? (
            <Alert variant="success" title="Email verified">
              {submitSuccess}
            </Alert>
          ) : null}

          {submitError ? (
            <Alert variant="danger" onDismiss={() => setSubmitError(null)}>
              {submitError}
            </Alert>
          ) : null}

          {resendSuccess ? (
            <Alert
              variant="info"
              onDismiss={() => setResendSuccess(null)}
            >
              {resendSuccess}
            </Alert>
          ) : null}

          {resendError ? (
            <Alert variant="danger" onDismiss={() => setResendError(null)}>
              {resendError}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <FormField
              label="Work email"
              htmlFor="verify-email"
              required
              error={fieldErrors.email}
            >
              <Input
                ref={emailRef}
                id="verify-email"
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
                  if (resendError) setResendError(null);
                  if (resendSuccess) setResendSuccess(null);
                  if (cooldownRemaining > 0) setCooldownRemaining(0);
                }}
                hasError={Boolean(fieldErrors.email)}
                aria-describedby={
                  fieldErrors.email ? "verify-email-error" : undefined
                }
                disabled={formDisabled}
              />
            </FormField>

            <FormField
              label="Verification code"
              htmlFor="verify-code"
              required
              hint="Enter the 6-digit code from your email. Codes expire after 10 minutes."
              error={fieldErrors.code}
            >
              <Input
                ref={codeRef}
                id="verify-code"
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
                  if (resendError) setResendError(null);
                }}
                hasError={Boolean(fieldErrors.code)}
                aria-describedby={
                  fieldErrors.code ? "verify-code-error" : "verify-code-hint"
                }
                className="text-center font-mono text-lg tracking-[0.35em]"
                disabled={formDisabled}
              />
            </FormField>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-dashed border-border-subtle bg-surface-subtle/60 px-3.5 py-3">
              <p className="text-xs leading-relaxed text-text-secondary">
                Didn&apos;t receive a code? Check your spam folder or request a
                new one.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResend}
                disabled={resendDisabled}
                isLoading={isResending}
              >
                {isResending
                  ? "Sending..."
                  : cooldownRemaining > 0
                    ? `Resend code in ${cooldownRemaining}s`
                    : "Resend code"}
              </Button>
            </div>

            <Button
              type="submit"
              className="w-full"
              size="lg"
              isLoading={isSubmitting}
              disabled={isResending || isVerified}
              rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              {isSubmitting ? "Verifying..." : "Verify email"}
            </Button>
          </form>
        </div>
      </div>

      <p className="text-center text-sm text-text-secondary">
        Already verified your email?{" "}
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
