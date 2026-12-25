"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ArrowRight, MailCheck } from "lucide-react";
import { Alert, Button, FormField, Input } from "@/components/ui";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { authApi } from "@/lib/api/services";
import { cn, safeRedirectPath } from "@/lib/utils";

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
  const [codeFocused, setCodeFocused] = React.useState(false);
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
    isSubmitting || isResending || isVerified || cooldownRemaining > 0;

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
        response?.message || "Email verified successfully. You can now sign in."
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
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      <div className="flex flex-col items-center space-y-2 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full border border-brand-100 bg-brand-50 text-brand-600">
          <MailCheck className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="pt-1 text-[22px] font-semibold tracking-[-0.025em] text-text-primary">
          Verify your email
        </h1>
        <p className="text-sm leading-relaxed text-text-secondary">
          Enter the 6-digit verification code sent to your email address.
        </p>
      </div>

      <div className="space-y-4">
        {isVerified && submitSuccess ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="success" title="Email verified">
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

        {resendSuccess ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="info" onDismiss={() => setResendSuccess(null)}>
              {resendSuccess}
            </Alert>
          </motion.div>
        ) : null}

        {resendError ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="danger" onDismiss={() => setResendError(null)}>
              {resendError}
            </Alert>
          </motion.div>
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
            hint="Codes expire after 10 minutes."
            error={fieldErrors.code}
          >
            {/* Segmented visual digit slots synced over one accessible OTP input */}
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
                id="verify-code"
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
                  if (resendError) setResendError(null);
                }}
                aria-invalid={Boolean(fieldErrors.code) || undefined}
                aria-describedby={
                  fieldErrors.code ? "verify-code-error" : "verify-code-hint"
                }
                disabled={formDisabled}
                className="absolute inset-0 h-12 w-full cursor-text bg-transparent text-transparent caret-transparent focus:outline-none disabled:cursor-not-allowed"
              />
            </div>
          </FormField>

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

          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 pt-1 text-xs text-text-secondary">
            <span>Didn&apos;t receive a code?</span>
            <button
              type="button"
              onClick={handleResend}
              disabled={resendDisabled}
              className="cursor-pointer rounded-sm font-semibold text-brand-600 transition-colors duration-[var(--hl-duration-fast)] hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)] disabled:cursor-not-allowed disabled:text-text-muted disabled:no-underline"
            >
              {isResending
                ? "Sending..."
                : cooldownRemaining > 0
                  ? `Resend code in ${cooldownRemaining}s`
                  : "Resend code"}
            </button>
          </div>
        </form>
      </div>

      <div className="border-t border-border-subtle pt-5 text-center text-[13px] text-text-secondary">
        Already verified your email?{" "}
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
