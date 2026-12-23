import * as React from "react";
import type { Metadata } from "next";
import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description:
    "Sign in to your HireLens workspace to manage jobs, candidates, and evidence-backed hiring workflows.",
};

export default function LoginPage() {
  return (
    <React.Suspense fallback={<AuthFormSkeleton />}>
      <LoginForm />
    </React.Suspense>
  );
}
