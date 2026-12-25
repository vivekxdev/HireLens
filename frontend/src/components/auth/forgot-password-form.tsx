"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ArrowRight, KeyRound } from "lucide-react";
import { Alert, Button, FormField, Input } from "@/components/ui";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { authApi } from "@/lib/api/services";
import { safeRedirectPath } from "@/lib/utils";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_FORGOT_MESSAGE =
  "If an account exists for that email address, a password reset code has been sent.";

export function ForgotPasswordForm() {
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
  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = React.useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = React.useState<string | null>(
    null
  );
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const emailRef = React.useRef<HTMLInputElement>(null);

  function validate(): boolean {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setFieldError("Email address is required.");
      emailRef.current?.focus();
      return false;
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setFieldError("Enter a valid email address.");
      emailRef.current?.focus();
      return false;
    }
    setFieldError(null);
    return true;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmittedEmail(null);
    if (!validate()) return;

    const normalizedEmail = email.trim().toLowerCase();

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const response = await authApi.forgotPassword({
        email: normalizedEmail,
      });
      setSubmittedEmail(normalizedEmail);
      setSubmitSuccess(response?.message || DEFAULT_FORGOT_MESSAGE);
    } catch (error) {
      setSubmitError(
        getReadableErrorMessage(
          error,
          "Unable to request a password reset code. Please try again."
        )
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  const resetParams = new URLSearchParams();
  if (submittedEmail) resetParams.set("email", submittedEmail);
  if (preserveNext) resetParams.set("next", nextPath);
  const resetQuery = resetParams.toString();
  const resetHref = resetQuery
    ? `/reset-password?${resetQuery}`
    : "/reset-password";

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      <div className="flex flex-col items-center space-y-2 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full border border-brand-100 bg-brand-50 text-brand-600">
          <KeyRound className="h-5 w-5" aria-hidden="true" />
        </span>
        <h1 className="pt-1 text-[22px] font-semibold tracking-[-0.025em] text-text-primary">
          Reset your password
        </h1>
        <p className="text-sm leading-relaxed text-text-secondary">
          Enter your work email and we&apos;ll send a 6-digit recovery code.
        </p>
      </div>

      <div className="space-y-4">
        {submitSuccess ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="success" title="Check your email">
              <p>{submitSuccess}</p>
              <Link
                href={resetHref}
                className="mt-2 inline-flex items-center gap-1 font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
              >
                Enter reset code
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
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
            htmlFor="forgot-email"
            required
            hint="For your security, we only send a code if the address belongs to a verified HireLens account."
            error={fieldError}
          >
            <Input
              ref={emailRef}
              id="forgot-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (fieldError) setFieldError(null);
                if (submitError) setSubmitError(null);
                if (submitSuccess) setSubmitSuccess(null);
                if (submittedEmail) setSubmittedEmail(null);
              }}
              hasError={Boolean(fieldError)}
              aria-describedby={
                fieldError ? "forgot-email-error" : "forgot-email-hint"
              }
              disabled={isSubmitting}
            />
          </FormField>

          <Button
            type="submit"
            className="w-full"
            size="lg"
            isLoading={isSubmitting}
            rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            {isSubmitting ? "Sending reset code..." : "Send reset code"}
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
