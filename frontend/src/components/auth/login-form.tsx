"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { Alert, Button, FormField, Input, Label } from "@/components/ui";
import { PasswordInput } from "@/components/auth/password-input";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/lib/auth/auth-context";
import { safeRedirectPath } from "@/lib/utils";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, status, sessionError, clearSessionError } = useAuth();

  const rawNext = searchParams.get("next");
  const nextPath = safeRedirectPath(rawNext);
  const preserveNext =
    rawNext !== null && rawNext.trim().length > 0 && nextPath !== "/dashboard";
  const registerHref = preserveNext
    ? `/register?next=${encodeURIComponent(nextPath)}`
    : "/register";
  const forgotPasswordHref = preserveNext
    ? `/forgot-password?next=${encodeURIComponent(nextPath)}`
    : "/forgot-password";

  const prefilledEmail = searchParams.get("email") ?? "";
  const justRegistered = searchParams.get("registered") === "1";
  const justVerified = searchParams.get("verified") === "1";
  const justReset = searchParams.get("reset") === "1";

  const [email, setEmail] = React.useState(prefilledEmail);
  const [password, setPassword] = React.useState("");
  const [fieldErrors, setFieldErrors] = React.useState<{
    email?: string;
    password?: string;
  }>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [verificationEmail, setVerificationEmail] = React.useState<
    string | null
  >(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (status === "authenticated") {
      router.replace(nextPath);
    }
  }, [status, nextPath, router]);

  function validate(): boolean {
    const nextErrors: { email?: string; password?: string } = {};
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      nextErrors.email = "Email address is required.";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = "Enter a valid email address.";
    }
    if (!password) {
      nextErrors.password = "Password is required.";
    }
    setFieldErrors(nextErrors);

    if (nextErrors.email) {
      emailRef.current?.focus();
      return false;
    }
    if (nextErrors.password) {
      passwordRef.current?.focus();
      return false;
    }
    return true;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    setSubmitError(null);
    setVerificationEmail(null);
    clearSessionError();
    if (!validate()) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      router.replace(nextPath);
    } catch (error) {
      setSubmitError(
        getReadableErrorMessage(
          error,
          "Unable to sign in. Please check your credentials and try again."
        )
      );
      if (error instanceof ApiError && error.isForbidden) {
        setVerificationEmail(email.trim().toLowerCase());
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  const verificationHref = verificationEmail
    ? `/verify-email?email=${encodeURIComponent(
        verificationEmail
      )}${preserveNext ? `&next=${encodeURIComponent(nextPath)}` : ""}`
    : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      <div className="space-y-1.5 text-center">
        <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-text-primary">
          Sign in to HireLens
        </h1>
        <p className="text-sm text-text-secondary">
          Enter your work email and password to continue.
        </p>
      </div>

      <div className="space-y-4">
        {justRegistered ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="success" title="Account created">
              Your organization account is ready. Sign in below to continue.
            </Alert>
          </motion.div>
        ) : null}

        {justVerified ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="success" title="Email verified">
              Your email address is verified. Sign in below to continue.
            </Alert>
          </motion.div>
        ) : null}

        {justReset ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="success" title="Password updated">
              Your password has been reset. Sign in with your new password.
            </Alert>
          </motion.div>
        ) : null}

        {!submitError && sessionError ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert variant="warning" onDismiss={clearSessionError}>
              {sessionError}
            </Alert>
          </motion.div>
        ) : null}

        {submitError ? (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Alert
              variant="danger"
              onDismiss={() => {
                setSubmitError(null);
                setVerificationEmail(null);
              }}
            >
              <p>{submitError}</p>
              {verificationHref ? (
                <Link
                  href={verificationHref}
                  className="mt-2 inline-flex items-center gap-1 font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                >
                  Verify your email
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : null}
            </Alert>
          </motion.div>
        ) : null}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <FormField
            label="Work email"
            htmlFor="login-email"
            required
            error={fieldErrors.email}
          >
            <Input
              ref={emailRef}
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({ ...prev, email: undefined }));
                }
                if (submitError) setSubmitError(null);
                if (verificationEmail) setVerificationEmail(null);
              }}
              hasError={Boolean(fieldErrors.email)}
              aria-describedby={
                fieldErrors.email ? "login-email-error" : undefined
              }
              disabled={isSubmitting}
            />
          </FormField>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="login-password" required>
                Password
              </Label>
              <Link
                href={forgotPasswordHref}
                className="rounded-sm text-xs font-medium text-brand-600 transition-colors duration-[var(--hl-duration-fast)] hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)]"
              >
                Forgot password?
              </Link>
            </div>
            <PasswordInput
              ref={passwordRef}
              id="login-password"
              name="password"
              autoComplete="current-password"
              placeholder="Enter your password"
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
              aria-describedby={
                fieldErrors.password ? "login-password-error" : undefined
              }
              disabled={isSubmitting}
            />
            {fieldErrors.password ? (
              <p
                id="login-password-error"
                role="alert"
                className="text-xs font-medium text-danger-600"
              >
                {fieldErrors.password}
              </p>
            ) : null}
          </div>

          <Button
            type="submit"
            className="w-full"
            size="lg"
            isLoading={isSubmitting}
            rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
          >
            {isSubmitting ? "Signing in..." : "Sign in"}
          </Button>
        </form>
      </div>

      <div className="border-t border-border-subtle pt-5 text-center text-[13px] text-text-secondary">
        New to HireLens?{" "}
        <Link
          href={registerHref}
          className="font-semibold text-brand-600 transition-colors duration-[var(--hl-duration-fast)] hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          Create an organization account
        </Link>
      </div>
    </motion.div>
  );
}
