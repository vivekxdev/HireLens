"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { Alert, Button, FormField, Input } from "@/components/ui";
import { InvitationRegisterForm } from "@/components/auth/invitation-register-form";
import { PasswordInput } from "@/components/auth/password-input";
import { getReadableErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/lib/auth/auth-context";
import { cn, safeRedirectPath } from "@/lib/utils";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_FIRST_NAME_LENGTH = 100;
const MAX_ORG_NAME_LENGTH = 255;

interface RegisterFieldErrors {
  firstName?: string;
  organizationName?: string;
  email?: string;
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

export function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register, status } = useAuth();

  const rawNext = searchParams.get("next");
  const inviteToken = searchParams.get("invite")?.trim() ?? "";
  const nextPath = safeRedirectPath(rawNext);
  const preserveNext =
    rawNext !== null && rawNext.trim().length > 0 && nextPath !== "/dashboard";
  const signInHref = preserveNext
    ? `/login?next=${encodeURIComponent(nextPath)}`
    : "/login";

  const [firstName, setFirstName] = React.useState("");
  const [organizationName, setOrganizationName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");

  const [fieldErrors, setFieldErrors] = React.useState<RegisterFieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const firstNameRef = React.useRef<HTMLInputElement>(null);
  const orgRef = React.useRef<HTMLInputElement>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);
  const confirmPasswordRef = React.useRef<HTMLInputElement>(null);

  const passwordLevel = getPasswordLevel(password);

  React.useEffect(() => {
    if (status === "authenticated" && !inviteToken) {
      router.replace(nextPath);
    }
  }, [status, nextPath, router, inviteToken]);

  if (inviteToken) {
    return <InvitationRegisterForm token={inviteToken} />;
  }

  function focusFirstError(errors: RegisterFieldErrors) {
    if (errors.firstName) {
      firstNameRef.current?.focus();
    } else if (errors.organizationName) {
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
    const trimmedFirstName = firstName.trim();
    const trimmedOrg = organizationName.trim();
    const trimmedEmail = email.trim();

    if (!trimmedFirstName) {
      errors.firstName = "First name is required.";
    } else if (trimmedFirstName.length > MAX_FIRST_NAME_LENGTH) {
      errors.firstName = `First name must be ${MAX_FIRST_NAME_LENGTH} characters or fewer.`;
    }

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
      const normalizedEmail = email.trim().toLowerCase();
      await register({
        first_name: firstName.trim(),
        organization_name: organizationName.trim(),
        email: normalizedEmail,
        password,
      });
      const verifyEmailHref = `/verify-email?email=${encodeURIComponent(
        normalizedEmail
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
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      <div className="space-y-1.5 text-center">
        <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-text-primary">
          Create your workspace
        </h1>
        <p className="text-sm text-text-secondary">
          Register your organization and verify your email to get started.
        </p>
      </div>

      <div className="space-y-4">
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
            label="First name"
            htmlFor="register-first-name"
            required
            error={fieldErrors.firstName}
          >
            <Input
              ref={firstNameRef}
              id="register-first-name"
              name="first_name"
              type="text"
              autoComplete="given-name"
              placeholder="Vivek"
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
              aria-describedby={
                fieldErrors.firstName ? "register-first-name-error" : undefined
              }
              disabled={isSubmitting}
            />
          </FormField>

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
                fieldErrors.organizationName ? "register-org-error" : undefined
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

      <div className="border-t border-border-subtle pt-5 text-center text-[13px] text-text-secondary">
        Already have an account?{" "}
        <Link
          href={signInHref}
          className="font-semibold text-brand-600 transition-colors duration-[var(--hl-duration-fast)] hover:text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          Sign in
        </Link>
      </div>
    </motion.div>
  );
}
