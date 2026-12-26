"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { BrandLogo, Button, buttonVariants } from "@/components/ui";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    // Emit only non-PII diagnostic metadata.
    if (process.env.NODE_ENV !== "production") {
      console.error("Route error boundary triggered", {
        name: error.name,
        digest: error.digest,
      });
    }
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 text-center">
      <div className="mb-8">
        <Link href="/" aria-label="HireLens home">
          <BrandLogo />
        </Link>
      </div>
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-danger-50 text-danger-600 ring-1 ring-inset ring-danger-200">
        <AlertTriangle className="h-5 w-5" aria-hidden="true" />
      </div>
      <h1 className="mt-4 text-2xl font-semibold tracking-[-0.025em] text-text-primary">
        Something went wrong
      </h1>
      <p className="mt-2 max-w-md text-sm text-text-secondary">
        An unexpected error interrupted this page. Try again, or return home to
        continue working.
      </p>
      {error.digest ? (
        <p className="mt-3 font-mono text-xs text-text-muted">
          Reference: {error.digest}
        </p>
      ) : null}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button
          type="button"
          onClick={reset}
          leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
        >
          Try again
        </Button>
        <Link
          href="/"
          className={buttonVariants({ variant: "outline", size: "md" })}
        >
          <Home className="h-4 w-4" aria-hidden="true" />
          Back to home
        </Link>
      </div>
    </div>
  );
}
