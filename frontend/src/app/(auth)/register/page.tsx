import * as React from "react";
import type { Metadata } from "next";
import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";
import { RegisterForm } from "@/components/auth/register-form";

export const metadata: Metadata = {
  title: "Create account",
  description:
    "Create your HireLens organization account and start screening candidates with evidence-backed matching.",
};

export default function RegisterPage() {
  return (
    <React.Suspense fallback={<AuthFormSkeleton />}>
      <RegisterForm />
    </React.Suspense>
  );
}
