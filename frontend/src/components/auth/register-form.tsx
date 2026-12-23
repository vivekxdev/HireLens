"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Alert, Button, FormField, Input } from "@/components/ui";
import { PasswordInput } from "@/components/auth/password-input";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/lib/auth/auth-context";
import { safeRedirectPath } from "@/lib/utils";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_ORG_NAME_LENGTH = 255;

interface RegisterFieldErrors {
  organizationName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register, status } = useAuth();

  const rawNext = searchParams.get("next");
  const nextPath = safeRedirectPath(rawNext);
  const preserveNext =
    rawNext !== null && rawNext.trim().length > 0 && nextPath !== "/dashboard";
  const signInHref = preserveNext
    ? `/login?next=${encodeURIComponent(nextPath)}`
    : "/login";

  const [organizationName, setOrganizationName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");

  const [fieldErrors, setFieldErrors] = React.useState<RegisterFieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const orgRef = React.useRef<HTMLInputElement>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const confirmPasswordRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (status === "authenticated") {
      router.replace(nextPath);
    }
  }, [status, nextPath, router]);

  function focusFirstError(errors: RegisterFieldErrors) {
    if (errors.organizationName) {
      orgRef.current?.focus();
    } else if (errors.email) {
      emailRef.current?.focus();
    } else if (errors.password) {
      passwordRef.current?.focus();
    } else if (errors.confirmPassword) {
      confirmPasswordRef.current?.focus();
    }
  }

  function validate(): boolean {
    const errors: RegisterFieldErrors = {};
    const trimmedOrg = organizationName.trim();
    const trimmedEmail = email.trim();

    if (!trimmedOrg) {
      errors.organizationName = "Organization name is required.";
    } else if (trimmedOrg.length > MAX_ORG_NAME_LENGTH) {
      errors.organizationName = `Organization name must be ${MAX_ORG_NAME_LENGTH} characters or fewer.`;
    }

    if (!trimmedEmail) {
      errors.email = "Email address is required.";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      errors.email = "Enter a valid email address.";
    }

    if (!password) {
      errors.password = "Password is required.";
    } else if (password.length < MIN_PASSWORD_LENGTH) {
      errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
    }

    if (!confirmPassword) {
      errors.confirmPassword = "Confirm your password.";
    } else if (confirmPassword !== password) {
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
    if (submittingRef.current) return;
    setSubmitError(null);
    if (!validate()) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const registeredUser = await register({
        organization_name: organizationName.trim(),
        email: email.trim().toLowerCase(),
        password,
      });
      const verifyEmailHref = `/verify-email?email=${encodeURIComponent(
        registeredUser.email
      )}${preserveNext ? `&next=${encodeURIComponent(nextPath)}` : ""}`;
      router.replace(verifyEmailHref);
    } catch (error) {
      setSubmitError(
        getReadableErrorMessage(
          error,
          "Unable to create your account. Please try again."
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
          Get started
        </p>
        <h1 className="text-2xl font-bold tracking-[-0.025em] text-text-primary sm:text-3xl">
          Create your organization
        </h1>
        <p className="text-sm leading-relaxed text-text-secondary">
          Set up your HireLens workspace. You will be registered as the
          organization administrator and receive a verification code by email.
        </p>
      </div>

      <div className="rounded-[var(--radius-dialog)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)] sm:p-7">
        <div className="space-y-4">
          {submitError ? (
            <Alert variant="danger" onDismiss={() => setSubmitError(null)}>
              {submitError}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <FormField
              label="Organization name"
              htmlFor="register-org"
              required
              error={fieldErrors.organizationName}
            >
              <Input
                ref={orgRef}
                id="register-org"
                name="organization_name"
                type="text"
                autoComplete="organization"
                placeholder="Acme Talent Group"
                maxLength={MAX_ORG_NAME_LENGTH}
                value={organizationName}
                onChange={(e) => {
                  setOrganizationName(e.target.value);
                  if (fieldErrors.organizationName) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      organizationName: undefined,
                    }));
                  }
                  if (submitError) setSubmitError(null);
                }}
                hasError={Boolean(fieldErrors.organizationName)}
                aria-describedby={
                  fieldErrors.organizationName
                    ? "register-org-error"
                    : undefined
                }
                disabled={isSubmitting}
              />
            </FormField>

            <FormField
              label="Work email"
              htmlFor="register-email"
              required
              error={fieldErrors.email}
            >
              <Input
                ref={emailRef}
                id="register-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="admin@company.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }
                  if (submitError) setSubmitError(null);
                }}
                hasError={Boolean(fieldErrors.email)}
                aria-describedby={
                  fieldErrors.email ? "register-email-error" : undefined
                }
                disabled={isSubmitting}
              />
            </FormField>

            <FormField
              label="Password"
              htmlFor="register-password"
              required
              hint={`Must be at least ${MIN_PASSWORD_LENGTH} characters.`}
              error={fieldErrors.password}
            >
              <PasswordInput
                ref={passwordRef}
                id="register-password"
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
                aria-describedby={
                  fieldErrors.password
                    ? "register-password-error"
                    : "register-password-hint"
                }
                disabled={isSubmitting}
              />
            </FormField>

            <FormField
              label="Confirm password"
              htmlFor="register-confirm-password"
              required
              error={fieldErrors.confirmPassword}
            >
              <PasswordInput
                ref={confirmPasswordRef}
                id="register-confirm-password"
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
                aria-describedby={
                  fieldErrors.confirmPassword
                    ? "register-confirm-password-error"
                    : undefined
                }
                disabled={isSubmitting}
                showLabel="Show password confirmation"
                hideLabel="Hide password confirmation"
              />
            </FormField>

            <Button
              type="submit"
              className="w-full"
              size="lg"
              isLoading={isSubmitting}
              rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              {isSubmitting ? "Creating workspace..." : "Create account"}
            </Button>
          </form>
        </div>
      </div>

      <p className="text-center text-sm text-text-secondary">
        Already have an account?{" "}
        <Link
          href={signInHref}
          className="font-semibold text-brand-600 transition-colors duration-[var(--hl-duration-fast)] hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
