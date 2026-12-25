import * as React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AnimatedShinyText } from "@/components/magicui/animated-shiny-text";
import { GridPattern } from "@/components/magicui/grid-pattern";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { LandingHeader } from "@/components/marketing/landing-header";
import { ProductShowcase } from "@/components/marketing/product-showcase";
import { BlurText } from "@/components/reactbits/blur-text";
import { buttonVariants } from "@/components/ui";

export const metadata: Metadata = {
  title: { absolute: "HireLens — Evidence-backed AI recruiting" },
  description:
    "HireLens turns resumes into structured candidate profiles, explains every match with job-relevant evidence, and keeps your hiring workflow in one focused workspace.",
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

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-text-primary">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[var(--radius-control)] focus:bg-brand-600 focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-[var(--shadow-popover)] focus:outline-none focus:ring-4 focus:ring-[var(--hl-ring-brand)]"
      >
        Skip to main content
      </a>

      <LandingHeader />

      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 flex-col justify-center"
      >
        <section
          aria-labelledby="hero-heading"
          className="relative overflow-hidden py-12 sm:py-16 lg:py-20"
        >
          <GridPattern
            width={44}
            height={44}
            squares={[
              [2, 1],
              [6, 2],
              [10, 1],
              [14, 3],
              [18, 2],
              [22, 1],
            ]}
            className="opacity-65 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_22%,#000_40%,transparent_100%)]"
          />

          <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <div className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-border-subtle bg-surface/90 px-3 py-1 text-xs font-medium shadow-[var(--shadow-xs)] backdrop-blur-sm">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-brand-600"
                  aria-hidden="true"
                />
                <AnimatedShinyText>
                  Evidence-backed recruiting workspace
                </AnimatedShinyText>
              </div>

              <h1
                id="hero-heading"
                className="mt-6 text-[2.35rem] font-bold leading-[1.06] tracking-[-0.04em] text-text-primary sm:text-5xl lg:text-[3.75rem]"
              >
                <span className="block">
                  <BlurText text="Smarter hiring." />
                </span>
                <span className="block text-brand-600">
                  <BlurText text="Better decisions." delay={0.14} />
                </span>
              </h1>

              <p className="mx-auto mt-5 max-w-[540px] text-balance text-[15px] leading-relaxed text-text-secondary sm:text-[17px]">
                Turn resumes into structured candidate profiles, understand
                every match with job-relevant evidence, and guide your team
                from screening to hiring decision.
              </p>

              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link
                  href="/register"
                  className={buttonVariants({
                    variant: "primary",
                    size: "lg",
                    className: "w-full sm:w-auto",
                  })}
                >
                  Get Started
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#product"
                  className={buttonVariants({
                    variant: "outline",
                    size: "lg",
                    className: "w-full sm:w-auto",
                  })}
                >
                  Explore Platform
                </a>
              </div>
            </div>

            <div id="product" className="mt-11 scroll-mt-24 sm:mt-14">
              <h2 className="sr-only">Interactive product preview</h2>
              <ProductShowcase />
            </div>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
