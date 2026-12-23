import * as React from "react";
import type { Metadata } from "next";
import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export const metadata: Metadata = {
  title: "Reset password",
  description:
    "Enter the 6-digit code from your email to set a new password for your HireLens account.",
};

export default function ResetPasswordPage() {
  return (
    <React.Suspense fallback={<AuthFormSkeleton />}>
      <ResetPasswordForm />
    </React.Suspense>
  );
}
