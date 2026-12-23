import * as React from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/ui";

const FOOTER_GROUPS = [
  {
    heading: "Product",
    links: [
      { href: "#features", label: "Features" },
      { href: "#how-it-works", label: "How it works" },
      { href: "#product", label: "Product preview" },
      { href: "#security", label: "Security" },
    ],
  },
  {
    heading: "Get started",
    links: [
      { href: "/register", label: "Create an account" },
      { href: "/login", label: "Sign in" },
    ],
  },
];

const FOOTER_LINK_CLASSES =
  "rounded-sm text-sm text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hl-ring-brand)]";

export function LandingFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-border-subtle bg-surface">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 sm:py-14 lg:px-8">
        <div className="grid gap-10 md:grid-cols-[1.4fr_1fr]">
          <div className="max-w-sm">
            <Link
              href="/"
              aria-label="HireLens home"
              className="inline-block rounded-[var(--radius-control)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
            >
              <BrandLogo showTagline />
            </Link>
            <p className="mt-4 text-sm leading-relaxed text-text-secondary">
              Evidence-backed resume screening, explainable candidate matching,
              and recruiter-led hiring workflows in one focused workspace.
            </p>
          </div>

          <nav
            aria-label="Footer navigation"
            className="grid grid-cols-2 gap-8 sm:gap-12"
          >
            {FOOTER_GROUPS.map((group) => (
              <div key={group.heading}>
                <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">
                  {group.heading}
                </h2>
                <ul className="mt-4 space-y-2.5">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href} className={FOOTER_LINK_CLASSES}>
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-border-subtle pt-6 text-xs text-text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>© {year} HireLens. All rights reserved.</p>
          <p>AI-assisted, recruiter-led hiring.</p>
        </div>
      </div>
    </footer>
  );
}
