"use client";

import * as React from "react";
import { KeyRound } from "lucide-react";
import { Alert, Button, FormField } from "@/components/ui";
import { PasswordInput } from "@/components/auth/password-input";
import { ApiError, getReadableErrorMessage } from "@/lib/api/errors";
import { authApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";

const MIN_PASSWORD_LENGTH = 8;
const DEFAULT_CHANGE_PASSWORD_SUCCESS = "Password changed successfully.";

interface ChangePasswordFieldErrors {
  currentPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
}

export interface ChangePasswordFormProps {
  onPasswordChanged?: () => void | Promise<void>;
}

export function ChangePasswordForm({
  onPasswordChanged,
}: ChangePasswordFormProps) {
  const { updateToken } = useAuth();
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [fieldErrors, setFieldErrors] =
    React.useState<ChangePasswordFieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const currentPasswordRef = React.useRef<HTMLInputElement>(null);
  const newPasswordRef = React.useRef<HTMLInputElement>(null);
  const confirmPasswordRef = React.useRef<HTMLInputElement>(null);

  function focusFirstError(errors: ChangePasswordFieldErrors) {
    if (errors.currentPassword) {
      currentPasswordRef.current?.focus();
    } else if (errors.newPassword) {
      newPasswordRef.current?.focus();
    } else if (errors.confirmPassword) {
      confirmPasswordRef.current?.focus();
    }
  }

  function validate(): boolean {
    const errors: ChangePasswordFieldErrors = {};

    if (!currentPassword) {
      errors.currentPassword = "Current password is required.";
    }

    if (!newPassword) {
      errors.newPassword = "New password is required.";
    } else if (newPassword.length < MIN_PASSWORD_LENGTH) {
      errors.newPassword = `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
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
    if (submittingRef.current) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    if (!validate()) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const response = await authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      const nextToken = response?.access_token;
      if (
        !nextToken ||
        typeof nextToken !== "string" ||
        nextToken.trim().length === 0
      ) {
        throw new ApiError(
          "The server returned an invalid authentication response.",
          502
        );
      }
      updateToken(nextToken);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setFieldErrors({});
      setSubmitSuccess(response.message || DEFAULT_CHANGE_PASSWORD_SUCCESS);
      void onPasswordChanged?.();
    } catch (error) {
      setSubmitError(
        getReadableErrorMessage(
          error,
          "Unable to change your password. Please try again."
        )
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {submitSuccess ? (
        <Alert variant="success" title="Password changed">
          {submitSuccess}
          <p className="mt-1 text-xs opacity-80">
            Your other active sessions have been signed out.
          </p>
        </Alert>
      ) : null}

      {submitError ? (
        <Alert variant="danger" onDismiss={() => setSubmitError(null)}>
          {submitError}
        </Alert>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <input
          type="text"
          name="username"
          autoComplete="username"
          defaultValue=""
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          readOnly
        />
        <FormField
          label="Current password"
          htmlFor="account-current-password"
          required
          error={fieldErrors.currentPassword}
        >
          <PasswordInput
            ref={currentPasswordRef}
            id="account-current-password"
            name="current_password"
            autoComplete="current-password"
            placeholder="Enter your current password"
            value={currentPassword}
            onChange={(event) => {
              setCurrentPassword(event.target.value);
              if (fieldErrors.currentPassword) {
                setFieldErrors((prev) => ({
                  ...prev,
                  currentPassword: undefined,
                }));
              }
              if (submitError) setSubmitError(null);
              if (submitSuccess) setSubmitSuccess(null);
            }}
            hasError={Boolean(fieldErrors.currentPassword)}
            aria-describedby={
              fieldErrors.currentPassword
                ? "account-current-password-error"
                : undefined
            }
            disabled={isSubmitting}
            showLabel="Show current password"
            hideLabel="Hide current password"
          />
        </FormField>

        <FormField
          label="New password"
          htmlFor="account-new-password"
          required
          hint={`Use at least ${MIN_PASSWORD_LENGTH} characters.`}
          error={fieldErrors.newPassword}
        >
          <PasswordInput
            ref={newPasswordRef}
            id="account-new-password"
            name="new_password"
            autoComplete="new-password"
            placeholder="Create a strong new password"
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
              if (submitSuccess) setSubmitSuccess(null);
            }}
            hasError={Boolean(fieldErrors.newPassword)}
            aria-describedby={
              fieldErrors.newPassword
                ? "account-new-password-error"
                : "account-new-password-hint"
            }
            disabled={isSubmitting}
            showLabel="Show new password"
            hideLabel="Hide new password"
          />
        </FormField>

        <FormField
          label="Confirm new password"
          htmlFor="account-confirm-password"
          required
          error={fieldErrors.confirmPassword}
        >
          <PasswordInput
            ref={confirmPasswordRef}
            id="account-confirm-password"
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
              if (submitSuccess) setSubmitSuccess(null);
            }}
            hasError={Boolean(fieldErrors.confirmPassword)}
            aria-describedby={
              fieldErrors.confirmPassword
                ? "account-confirm-password-error"
                : undefined
            }
            disabled={isSubmitting}
            showLabel="Show password confirmation"
            hideLabel="Hide password confirmation"
          />
        </FormField>

        <Button
          type="submit"
          isLoading={isSubmitting}
          leftIcon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
        >
          {isSubmitting ? "Updating password..." : "Change password"}
        </Button>
      </form>
    </div>
  );
}
