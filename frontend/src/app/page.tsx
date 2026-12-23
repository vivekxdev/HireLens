import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  Building2,
  CheckCircle2,
  ClipboardList,
  Eye,
  FileText,
  History,
  Lock,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
} from "lucide-react";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { LandingHeader } from "@/components/marketing/landing-header";
import { ProductPreview } from "@/components/marketing/product-preview";
import { ProductShowcase } from "@/components/marketing/product-showcase";
import { buttonVariants, Card } from "@/components/ui";

export const metadata: Metadata = {
  title: { absolute: "HireLens — Evidence-backed AI recruiting" },
  description:
    "HireLens turns resumes into structured candidate profiles, explains every match with job-relevant evidence, and keeps your entire hiring workflow in one focused workspace.",
  keywords: [
    "AI recruiting software",
    "resume screening",
    "explainable candidate matching",
    "recruiter workflow",
    "HireLens",
  ],
  openGraph: {
    title: "HireLens — Evidence-backed AI recruiting",
    description:
      "Structured resume profiles, explainable candidate matching, and recruiter-led hiring workflows in one focused workspace.",
    type: "website",
    siteName: "HireLens",
  },
};

const FEATURES = [
  {
    icon: FileText,
    title: "Structured resume profiles",
    description:
      "Turn PDF resumes into organized candidate profiles with skills, work history, education, and certifications ready to review.",
  },
  {
    icon: Sparkles,
    title: "Explainable AI matching",
    description:
      "Score candidates against each job with weighted signals and cited evidence, so every recommendation is easy to understand.",
  },
  {
    icon: ClipboardList,
    title: "Recruiter workflow",
    description:
      "Shortlist, advance, and record hiring decisions in a clear pipeline with an immutable history of every transition.",
  },
  {
    icon: BarChart3,
    title: "Hiring analytics",
    description:
      "Monitor active roles, pipeline movement, interviews, time to hire, and funnel conversion from one dashboard.",
  },
  {
    icon: Users,
    title: "Team access and roles",
    description:
      "Give organization admins and recruiters clear, role-appropriate access to the workspace they need.",
  },
  {
    icon: ShieldCheck,
    title: "Organization-scoped security",
    description:
      "Keep jobs, resumes, and candidate data isolated to your organization with tenant-aware access controls.",
  },
];

const STEPS = [
  {
    icon: Briefcase,
    title: "Create a job",
    description:
      "Define the role, required skills, and the evaluation weights that reflect what matters for the position.",
  },
  {
    icon: Upload,
    title: "Upload resumes",
    description:
      "Add candidate PDFs and let HireLens extract structured profiles with skills, experience, and education.",
  },
  {
    icon: Sparkles,
    title: "Match and decide",
    description:
      "Review evidence-backed match scores, compare candidates, shortlist, and record hiring decisions with your team.",
  },
];

const SECURITY_POINTS = [
  {
    icon: Building2,
    title: "Organization isolation",
    description:
      "Jobs, candidates, and resumes are scoped to your organization so teams work within clear tenant boundaries.",
  },
  {
    icon: Lock,
    title: "Role-based access",
    description:
      "Admin and recruiter roles keep workspace administration and recruiting access deliberate.",
  },
  {
    icon: Eye,
    title: "Explainable decisions",
    description:
      "Match scores show the signals and evidence behind them, with no black-box verdicts.",
  },
  {
    icon: History,
    title: "Recorded workflow history",
    description:
      "Candidate transitions are preserved in an immutable timeline for a clear, reviewable trail.",
  },
];

const HERO_CHECKS = [
  "Structured candidate profiles",
  "Explainable match scores",
  "Organization-scoped access",
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-canvas">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[var(--radius-control)] focus:bg-brand-600 focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-[var(--shadow-popover)] focus:outline-none focus:ring-4 focus:ring-[var(--hl-ring-brand)]"
      >
        Skip to main content
      </a>

      <LandingHeader />

      <main id="main-content" tabIndex={-1}>
        <section
          aria-labelledby="hero-heading"
          className="relative isolate overflow-hidden"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            <div className="absolute -top-24 left-1/2 h-[32rem] w-[48rem] -translate-x-1/2 rounded-full bg-brand-100/70 blur-3xl" />
            <div className="absolute -right-32 top-24 h-80 w-80 rounded-full bg-accent-100/70 blur-3xl" />
            <div className="absolute -left-24 top-72 h-72 w-72 rounded-full bg-info-50 blur-3xl" />
          </div>

          <div className="mx-auto max-w-7xl px-4 pb-16 pt-12 sm:px-6 sm:pb-20 sm:pt-16 lg:px-8 lg:pb-24 lg:pt-20">
            <div className="grid items-center gap-14 lg:grid-cols-12 lg:gap-10">
              <div className="lg:col-span-6">
                <span className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-brand-200/80 bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  AI-assisted recruiting, grounded in evidence
                </span>

                <h1
                  id="hero-heading"
                  className="mt-5 text-4xl font-bold tracking-[-0.035em] text-text-primary sm:text-5xl lg:text-[3.5rem] lg:leading-[1.05]"
                >
                  <span className="block">Hire with clarity,</span>
                  <span className="block text-brand-600">not guesswork.</span>
                </h1>

                <p className="mt-5 max-w-xl text-base leading-relaxed text-text-body sm:text-lg">
                  HireLens turns resumes into structured candidate profiles,
                  explains every match with job-relevant evidence, and brings
                  your entire hiring workflow into one focused workspace.
                </p>

                <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                  <Link
                    href="/register"
                    className={buttonVariants({
                      variant: "primary",
                      size: "lg",
                      className: "w-full sm:w-auto",
                    })}
                  >
                    Get started
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/login"
                    className={buttonVariants({
                      variant: "outline",
                      size: "lg",
                      className: "w-full sm:w-auto",
                    })}
                  >
                    Sign in
                  </Link>
                </div>

                <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2.5">
                  {HERO_CHECKS.map((item) => (
                    <li
                      key={item}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary sm:text-sm"
                    >
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-success-600"
                        aria-hidden="true"
                      />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-6">
                <ProductPreview className="mx-auto w-full max-w-xl lg:max-w-none" />
              </div>
            </div>
          </div>
        </section>

        <section
          id="features"
          aria-labelledby="features-heading"
          className="scroll-mt-24 border-y border-border-subtle bg-surface py-16 sm:py-20 lg:py-24"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
                Platform capabilities
              </p>
              <h2
                id="features-heading"
                className="mt-3 text-3xl font-bold tracking-[-0.03em] text-text-primary sm:text-4xl"
              >
                Everything you need to move from resume to decision.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-text-secondary sm:text-lg">
                Reduce manual screening busywork without giving up visibility
                into how candidates are evaluated.
              </p>
            </div>

            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
              {FEATURES.map(({ icon: Icon, title, description }) => (
                <Card key={title} className="h-full">
                  <div className="flex h-full flex-col p-6">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <h3 className="mt-4 text-base font-semibold tracking-[-0.015em] text-text-primary">
                      {title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-text-secondary">
                      {description}
                    </p>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="scroll-mt-24 py-16 sm:py-20 lg:py-24"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
                How it works
              </p>
              <h2
                id="how-it-works-heading"
                className="mt-3 text-3xl font-bold tracking-[-0.03em] text-text-primary sm:text-4xl"
              >
                A clearer path from applications to shortlist.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-text-secondary sm:text-lg">
                Set up your workspace in three straightforward steps and keep
                every hiring conversation grounded in the same candidate
                evidence.
              </p>
            </div>

            <div className="relative mt-12">
              <div
                aria-hidden="true"
                className="absolute left-[16.67%] right-[16.67%] top-6 hidden h-px bg-border-subtle md:block"
              />
              <ol className="relative grid gap-10 md:grid-cols-3 md:gap-8">
                {STEPS.map(({ icon: Icon, title, description }, index) => (
                  <li
                    key={title}
                    className="flex flex-col items-start md:items-center md:text-center"
                  >
                    <span className="relative z-10 flex h-12 w-12 items-center justify-center rounded-full border border-brand-200 bg-surface text-brand-600 shadow-[var(--shadow-card)] ring-8 ring-canvas">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <p className="mt-5 text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
                      Step {String(index + 1).padStart(2, "0")}
                    </p>
                    <h3 className="mt-2 text-lg font-semibold tracking-[-0.015em] text-text-primary">
                      {title}
                    </h3>
                    <p className="mt-2 max-w-xs text-sm leading-relaxed text-text-secondary">
                      {description}
                    </p>
                  </li>
                ))}
              </ol>
            </div>

            <div className="mt-12 flex justify-center">
              <Link
                href="/register"
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Get started
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>

        <section
          id="product"
          aria-labelledby="product-heading"
          className="auth-hero-pattern relative scroll-mt-24 overflow-hidden py-16 text-white sm:py-20 lg:py-24"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-200">
                Product preview
              </p>
              <h2
                id="product-heading"
                className="mt-3 text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl"
              >
                See how every match earns its score.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-white/75 sm:text-lg">
                From the first resume to the final decision, HireLens keeps
                candidate evidence, match signals, and workflow history close
                at hand.
              </p>
            </div>

            <div className="mt-12">
              <ProductShowcase />
            </div>

            <p className="mt-6 text-center text-xs text-white/60">
              Illustrative product preview with sample data.
            </p>
          </div>
        </section>

        <section
          id="security"
          aria-labelledby="security-heading"
          className="scroll-mt-24 border-b border-border-subtle bg-surface py-16 sm:py-20 lg:py-24"
        >
          <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:items-center lg:gap-16 lg:px-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
                Trust and security
              </p>
              <h2
                id="security-heading"
                className="mt-3 text-3xl font-bold tracking-[-0.03em] text-text-primary sm:text-4xl"
              >
                Built for confidential hiring data.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-text-secondary sm:text-lg">
                HireLens is structured around organization boundaries and
                recruiter oversight, so your team can evaluate candidates with
                confidence.
              </p>

              <div className="mt-6 rounded-[var(--radius-card)] border border-brand-100 bg-brand-50/60 p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-surface text-brand-600 ring-1 ring-inset ring-brand-200">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-text-primary">
                      Human-in-the-loop by design
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-text-body">
                      Matching helps your team compare candidates with evidence.
                      Recruiters review, shortlist, and make every hiring
                      decision.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <Card className="p-1 sm:p-2">
              <ul className="divide-y divide-border-subtle/80">
                {SECURITY_POINTS.map(({ icon: Icon, title, description }) => (
                  <li key={title} className="flex gap-3.5 p-4 sm:p-5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-surface-muted text-text-body ring-1 ring-inset ring-border-subtle">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold tracking-[-0.01em] text-text-primary">
                        {title}
                      </h3>
                      <p className="mt-1 text-sm leading-relaxed text-text-secondary">
                        {description}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </section>

        <section
          aria-labelledby="cta-heading"
          className="py-16 sm:py-20 lg:py-24"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="relative overflow-hidden rounded-[var(--radius-dialog)] bg-brand-950 px-6 py-12 shadow-[var(--shadow-dialog)] sm:px-10 sm:py-14 lg:px-14">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-500/30 blur-3xl"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-28 left-1/3 h-64 w-64 rounded-full bg-accent-500/20 blur-3xl"
              />

              <div className="relative grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
                <div className="max-w-2xl">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-200">
                    Start with clarity
                  </p>
                  <h2
                    id="cta-heading"
                    className="mt-3 text-2xl font-bold tracking-[-0.03em] text-white sm:text-3xl"
                  >
                    Ready to see the evidence behind your next hire?
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-brand-100 sm:text-base">
                    Create your HireLens workspace and bring structured
                    screening, explainable matching, and recruiter workflow
                    together.
                  </p>
                </div>

                <div className="flex flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
                  <Link
                    href="/register"
                    className={buttonVariants({
                      variant: "primary",
                      size: "lg",
                      className:
                        "bg-white text-brand-700 shadow-none hover:bg-brand-50 hover:text-brand-800 active:bg-brand-100 focus-visible:ring-white/40",
                    })}
                  >
                    Get started
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/login"
                    className={buttonVariants({
                      variant: "outline",
                      size: "lg",
                      className:
                        "border-white/20 bg-white/5 text-white shadow-none hover:border-white/40 hover:bg-white/10 hover:text-white active:bg-white/15 focus-visible:ring-white/40",
                    })}
                  >
                    Sign in
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
