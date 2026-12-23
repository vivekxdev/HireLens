import * as React from "react";
import type { Metadata } from "next";
import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export const metadata: Metadata = {
  title: "Forgot password",
  description:
    "Request a secure password reset code for your HireLens account by email.",
};

export default function ForgotPasswordPage() {
  return (
    <React.Suspense fallback={<AuthFormSkeleton />}>
      <ForgotPasswordForm />
    </React.Suspense>
  );
}
