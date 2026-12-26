"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, LayoutDashboard, RotateCcw } from "lucide-react";
import { Button, buttonVariants, Card, CardContent } from "@/components/ui";

export default function AppSectionError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      console.error("Workspace error boundary triggered", {
        name: error.name,
        digest: error.digest,
      });
    }
  }, [error]);

  return (
    <Card className="mx-auto my-8 max-w-lg">
      <CardContent className="flex flex-col items-center py-10 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-danger-50 text-danger-600 ring-1 ring-inset ring-danger-200">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-lg font-semibold tracking-[-0.02em] text-text-primary">
          This view couldn&apos;t be loaded
        </h1>
        <p className="mt-1.5 max-w-sm text-sm text-text-secondary">
          Something unexpected happened while displaying this page. Try again or
          return to your dashboard.
        </p>
        {error.digest ? (
          <p className="mt-3 font-mono text-xs text-text-muted">
            Reference: {error.digest}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <Button
            type="button"
            size="sm"
            onClick={reset}
            leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
          >
            Try again
          </Button>
          <Link
            href="/dashboard"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
            Go to dashboard
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}
