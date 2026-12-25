"use client";

import * as React from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, LayoutDashboard, Menu, X } from "lucide-react";
import { BrandLogo, buttonVariants } from "@/components/ui";
import { useAuth } from "@/lib/auth/auth-context";

export function LandingHeader() {
  const { status } = useAuth();
  const isAuthenticated = status === "authenticated";

  const [mobileOpen, setMobileOpen] = React.useState(false);
  const headerRef = React.useRef<HTMLElement>(null);
  const menuButtonRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    if (!mobileOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        headerRef.current &&
        !headerRef.current.contains(event.target as Node)
      ) {
        setMobileOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
        menuButtonRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileOpen]);

  function closeMobileMenu() {
    setMobileOpen(false);
  }

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b border-border-subtle/75 bg-surface/85 backdrop-blur-md supports-[backdrop-filter]:bg-surface/75"
    >
      <div className="relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          aria-label="HireLens home"
          className="shrink-0 rounded-[var(--radius-control)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          <BrandLogo />
        </Link>

        <div className="hidden items-center gap-2 sm:flex">
          {isAuthenticated ? (
            <Link
              href="/dashboard"
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
              Open dashboard
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className={buttonVariants({ variant: "primary", size: "sm" })}
              >
                Get Started
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </>
          )}
        </div>

        <button
          ref={menuButtonRef}
          type="button"
          aria-expanded={mobileOpen}
          aria-controls="landing-mobile-menu"
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border border-border-subtle bg-surface text-text-body shadow-[var(--shadow-xs)] transition-colors duration-[var(--hl-duration-fast)] hover:border-border-strong hover:bg-surface-subtle hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)] sm:hidden"
        >
          {mobileOpen ? (
            <X className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Menu className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        {mobileOpen ? (
          <motion.div
            id="landing-mobile-menu"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-x-0 top-full border-b border-border-subtle bg-surface px-4 pb-5 pt-4 shadow-[var(--shadow-dialog)] sm:hidden"
          >
            <nav
              aria-label="Mobile navigation"
              className="flex flex-col gap-2"
            >
              {isAuthenticated ? (
                <Link
                  href="/dashboard"
                  onClick={closeMobileMenu}
                  className={buttonVariants({
                    variant: "primary",
                    size: "md",
                    className: "w-full",
                  })}
                >
                  <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                  Open dashboard
                </Link>
              ) : (
                <>
                  <Link
                    href="/login"
                    onClick={closeMobileMenu}
                    className={buttonVariants({
                      variant: "outline",
                      size: "md",
                      className: "w-full",
                    })}
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    onClick={closeMobileMenu}
                    className={buttonVariants({
                      variant: "primary",
                      size: "md",
                      className: "w-full",
                    })}
                  >
                    Get Started
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </>
              )}
            </nav>
          </motion.div>
        ) : null}
      </div>
    </header>
  );
}
