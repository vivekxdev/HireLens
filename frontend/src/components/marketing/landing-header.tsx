"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  LayoutDashboard,
  Menu,
  X,
} from "lucide-react";
import { BrandLogo, buttonVariants } from "@/components/ui";
import { useAuth } from "@/lib/auth/auth-context";

const NAV_LINKS = [
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#product", label: "Product" },
  { href: "#security", label: "Security" },
];

const NAV_LINK_CLASSES =
  "rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]";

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
      className="sticky top-0 z-40 border-b border-border-subtle/80 bg-surface/90 backdrop-blur supports-[backdrop-filter]:bg-surface/80"
    >
      <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          aria-label="HireLens home"
          className="shrink-0 rounded-[var(--radius-control)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          <BrandLogo />
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 lg:flex"
        >
          {NAV_LINKS.map((link) => (
            <a key={link.href} href={link.href} className={NAV_LINK_CLASSES}>
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          {isAuthenticated ? (
            <Link
              href="/dashboard"
              className={buttonVariants({ variant: "primary", size: "md" })}
            >
              <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
              Open dashboard
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className={buttonVariants({ variant: "ghost", size: "md" })}
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className={buttonVariants({ variant: "primary", size: "md" })}
              >
                Get started
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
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
          className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border border-border-subtle bg-surface text-text-body shadow-[var(--shadow-xs)] transition-colors duration-[var(--hl-duration-fast)] hover:border-border-strong hover:bg-surface-subtle hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)] lg:hidden"
        >
          {mobileOpen ? (
            <X className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" aria-hidden="true" />
          )}
        </button>

        {mobileOpen ? (
          <div
            id="landing-mobile-menu"
            className="absolute inset-x-0 top-full border-b border-border-subtle bg-surface px-4 pb-5 pt-2 shadow-[var(--shadow-popover)] sm:px-6 lg:hidden"
          >
            <nav aria-label="Mobile navigation" className="flex flex-col">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={closeMobileMenu}
                  className="flex min-h-11 items-center rounded-[var(--radius-control)] px-3 text-sm font-medium text-text-body transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
                >
                  {link.label}
                </a>
              ))}
            </nav>

            <div className="mt-3 flex flex-col gap-2 border-t border-border-subtle pt-4">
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
                    Get started
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </header>
  );
}
