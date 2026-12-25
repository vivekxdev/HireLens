import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandLogo, buttonVariants } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 text-center">
      <div className="mb-8">
        <Link href="/" aria-label="HireLens home">
          <BrandLogo />
        </Link>
      </div>
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
        404
      </p>
      <h1 className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-text-primary">
        Page not found
      </h1>
      <p className="mt-2 max-w-sm text-sm text-text-secondary">
        The page you&apos;re looking for doesn&apos;t exist or may have been moved.
      </p>
      <div className="mt-6">
        <Link
          href="/"
          className={buttonVariants({ variant: "primary", size: "md" })}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to home
        </Link>
      </div>
    </div>
  );
}
