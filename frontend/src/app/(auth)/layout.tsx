import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Lock,
  Scale,
  Sparkles,
} from "lucide-react";
import { BrandLogo } from "@/components/ui";

const highlights = [
  {
    icon: Sparkles,
    title: "Structured resume extraction",
    description:
      "Turn PDF resumes into organized candidate profiles with skills, work history, education, and certifications.",
  },
  {
    icon: Scale,
    title: "Explainable weighted matching",
    description:
      "Review job-relevant signals and cited evidence behind every match score.",
  },
  {
    icon: Lock,
    title: "Organization-scoped security",
    description:
      "Tenant-isolated data, role-based access, and preserved hiring decision history.",
  },
];

const BRAND_LINK_CLASSES =
  "inline-flex rounded-[var(--radius-control)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]";

const LIGHT_BRAND_LINK_CLASSES =
  "inline-flex rounded-[var(--radius-control)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/40";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const year = new Date().getFullYear();

  return (
    <div className="grid min-h-screen overflow-hidden bg-canvas lg:grid-cols-12">
      <aside className="auth-hero-pattern relative hidden flex-col justify-between p-10 text-white lg:col-span-5 lg:flex xl:p-14">
        <div className="relative z-10">
          <Link
            href="/"
            aria-label="HireLens home"
            className={LIGHT_BRAND_LINK_CLASSES}
          >
            <BrandLogo tone="light" showTagline />
          </Link>
        </div>

        <div className="relative z-10 max-w-md space-y-8">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] bg-white/10 px-3 py-1 text-xs font-medium text-brand-200 ring-1 ring-inset ring-white/15">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Evidence-backed recruiting
            </span>
            <p className="text-3xl font-bold tracking-[-0.03em] text-white xl:text-4xl">
              Screen candidates with clarity, not guesswork.
            </p>
            <p className="text-sm leading-relaxed text-white/75">
              HireLens brings structured resume profiles, transparent match
              breakdowns, and recruiter-led hiring workflows into one focused
              workspace.
            </p>
          </div>

          <ul className="space-y-4">
            {highlights.map(({ icon: Icon, title, description }) => (
              <li key={title} className="flex items-start gap-3.5">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-white/10 text-brand-300 ring-1 ring-inset ring-white/10">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">{title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-white/70">
                    {description}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-xs text-white/60">
          Human-in-the-loop hiring. Recruiters make every decision.
        </p>
      </aside>

      <div className="relative isolate flex flex-col justify-between overflow-hidden px-4 py-6 sm:px-8 sm:py-8 lg:col-span-7 lg:px-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
        >
          <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand-100/60 blur-3xl" />
          <div className="absolute -bottom-24 -left-16 h-72 w-72 rounded-full bg-accent-100/50 blur-3xl" />
        </div>

        <div className="flex items-center justify-between gap-3">
          <Link
            href="/"
            aria-label="HireLens home"
            className={`${BRAND_LINK_CLASSES} lg:hidden`}
          >
            <BrandLogo showTagline />
          </Link>
          <Link
            href="/"
            className="ml-auto inline-flex items-center gap-1.5 rounded-[var(--radius-control)] px-2 py-1.5 text-sm font-medium text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to home
          </Link>
        </div>

        <main className="mx-auto my-8 w-full max-w-md sm:my-10">
          {children}
        </main>

        <div className="flex flex-col items-center justify-between gap-1 text-center text-xs text-text-muted sm:flex-row sm:text-left">
          <p>© {year} HireLens. All rights reserved.</p>
          <p>AI-assisted, recruiter-led hiring.</p>
        </div>
      </div>
    </div>
  );
}
