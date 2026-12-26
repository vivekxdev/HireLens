"use client";

import * as React from "react";
import { ProtectedRoute } from "@/components/auth/protected-route";
import { Header } from "@/components/layout/header";
import { Sidebar } from "@/components/layout/sidebar";
import { useAuth } from "@/lib/auth/auth-context";
import { WorkspaceOrganizationProvider } from "@/lib/auth/workspace-organization-context";
import { NotificationsProvider } from "@/lib/notifications/notifications-context";
import { cn } from "@/lib/utils";

const SIDEBAR_COLLAPSED_KEY = "hirelens.sidebar_collapsed";

function AppShellInner({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
      if (saved === "1") setCollapsed(true);
    } catch {
      // Ignore storage access errors gracefully.
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors gracefully.
      }
      return next;
    });
  }

  if (!user) return null;

  return (
    <WorkspaceOrganizationProvider userId={user.id} orgId={user.org_id}>
      <NotificationsProvider enabled={Boolean(user)}>
        <div className="min-h-screen overflow-x-clip bg-canvas">
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-[var(--radius-control)] focus:bg-brand-600 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-[var(--shadow-popover)] focus:outline-none focus:ring-4 focus:ring-[var(--hl-ring-brand)]"
          >
            Skip to main content
          </a>
          <React.Suspense fallback={null}>
            <Sidebar
              user={user}
              collapsed={collapsed}
              mobileOpen={mobileMenuOpen}
              onCloseMobile={() => setMobileMenuOpen(false)}
            />
          </React.Suspense>
          <div
            className={cn(
              "flex min-h-screen min-w-0 flex-col transition-[padding] duration-[var(--hl-duration-base)] ease-[var(--hl-ease)]",
              collapsed ? "lg:pl-[72px]" : "lg:pl-64"
            )}
          >
            <React.Suspense
              fallback={
                <div className="h-16 shrink-0 border-b border-border-subtle bg-surface" />
              }
            >
              <Header
                user={user}
                collapsed={collapsed}
                onToggleCollapse={toggleCollapsed}
                onOpenMobileMenu={() => setMobileMenuOpen(true)}
              />
            </React.Suspense>
            <main
              id="main-content"
              tabIndex={-1}
              className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8"
            >
              {children}
            </main>
          </div>
        </div>
      </NotificationsProvider>
    </WorkspaceOrganizationProvider>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <AppShellInner>{children}</AppShellInner>
    </ProtectedRoute>
  );
}
