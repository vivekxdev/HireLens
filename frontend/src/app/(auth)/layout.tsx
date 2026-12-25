import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { GridPattern } from "@/components/magicui/grid-pattern";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const year = new Date().getFullYear();

  return (
    <div className="relative flex min-h-screen flex-col bg-canvas text-text-primary">
      {/* Subtle architectural hairline grid fading cleanly behind the card */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <GridPattern
          width={40}
          height={40}
          className="opacity-65 [mask-image:radial-gradient(ellipse_58%_52%_at_50%_38%,#000_25%,transparent_100%)]"
        />
      </div>

      {/* Minimal top bar with Back to home */}
      <header className="relative z-10 flex h-16 shrink-0 items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-muted/80 hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to home
        </Link>
      </header>

      {/* Single centered auth column (420px max width, no split-screen) */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 pb-12 pt-2 sm:px-6">
        <div className="w-full max-w-[420px]">
          <div className="rounded-[var(--radius-dialog)] border border-border-subtle bg-surface p-6 shadow-[var(--shadow-card)] sm:p-8">
            {children}
          </div>
        </div>
      </main>

      {/* Minimal footer */}
      <footer className="relative z-10 shrink-0 px-4 pb-6 pt-2 text-center text-[11px] text-text-muted">
        <p>© {year} HireLens · AI-assisted, recruiter-led hiring.</p>
      </footer>
    </div>
  );
}
