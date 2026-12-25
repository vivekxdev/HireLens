import * as React from "react";
import Link from "next/link";

const FOOTER_LINK_CLASSES =
  "rounded-sm text-xs font-medium text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)]";

export function LandingFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-border-subtle/75 bg-surface/80">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-5 text-center sm:flex-row sm:px-6 sm:text-left lg:px-8">
        <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-text-secondary sm:justify-start">
          <span className="font-semibold tracking-[-0.015em] text-text-primary">
            HireLens
          </span>
          <span aria-hidden="true" className="text-border-strong">
            ·
          </span>
          <span>© {year} All rights reserved.</span>
          <span aria-hidden="true" className="hidden text-border-strong sm:inline">
            ·
          </span>
          <span className="hidden text-text-muted sm:inline">
            AI-assisted, recruiter-led hiring.
          </span>
        </div>

        <nav
          aria-label="Footer navigation"
          className="flex items-center gap-5"
        >
          <Link href="/login" className={FOOTER_LINK_CLASSES}>
            Sign in
          </Link>
          <Link href="/register" className={FOOTER_LINK_CLASSES}>
            Get Started
          </Link>
        </nav>
      </div>
    </footer>
  );
}
