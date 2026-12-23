import * as React from "react";
import type { Metadata } from "next";
import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";

export const metadata: Metadata = {
  title: "Verify email",
  description:
    "Verify your email address with the 6-digit code sent by HireLens to activate your organization workspace.",
};

export default function VerifyEmailPage() {
  return (
    <React.Suspense fallback={<AuthFormSkeleton />}>
      <VerifyEmailForm />
    </React.Suspense>
  );
}
