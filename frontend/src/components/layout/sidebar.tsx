"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LogOut, X } from "lucide-react";
import { BrandLogo, Tooltip } from "@/components/ui";
import {
  isNavItemActive,
  NAV_ITEMS,
  NAV_SECTIONS,
  type NavItem,
} from "@/components/layout/nav-config";
import { authApi } from "@/lib/api/services";
import { useAuth } from "@/lib/auth/auth-context";
import { useWorkspaceOrganization } from "@/lib/auth/workspace-organization-context";
import { formatUnreadBadge } from "@/lib/notifications/labels";
import { useNotifications } from "@/lib/notifications/notifications-context";
import type { UserRead } from "@/lib/types/api";
import { cn, getFirstName, getFirstNameInitial } from "@/lib/utils";

interface SidebarProps {
  user: UserRead;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function SidebarLink({
  item,
  isActive,
  collapsed,
  unreadBadge,
  onNavigate,
}: {
  item: NavItem;
  isActive: boolean;
  collapsed: boolean;
  unreadBadge?: string | null;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={isActive ? "page" : undefined}
      aria-label={
        collapsed
          ? unreadBadge
            ? `${item.label} (${unreadBadge} unread)`
            : item.label
          : undefined
      }
      className={cn(
        "group relative flex items-center rounded-[var(--radius-control)] text-sm font-medium transition-[background-color,color] duration-[var(--hl-duration-fast)] ease-[var(--hl-ease)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]",
        collapsed ? "h-10 w-10 justify-center mx-auto" : "gap-2.5 px-3 py-2",
        isActive
          ? "bg-brand-50 text-brand-700"
          : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
      )}
    >
      <Icon
        className={cn(
          "h-4 w-4 shrink-0 transition-colors duration-[var(--hl-duration-fast)]",
          isActive
            ? "text-brand-600"
            : "text-text-muted group-hover:text-text-body"
        )}
        aria-hidden="true"
      />
      {collapsed ? (
        unreadBadge ? (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-brand-600 ring-2 ring-surface"
          />
        ) : null
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {unreadBadge ? (
            <span
              data-testid="sidebar-notifications-badge"
              aria-label={`${unreadBadge} unread notifications`}
              className="rounded-[var(--radius-pill)] bg-brand-600 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white tabular-nums"
            >
              {unreadBadge}
            </span>
          ) : item.statusBadge ? (
            <span className="rounded-[var(--radius-pill)] bg-surface-muted px-1.5 py-0.5 text-[10px] font-medium text-text-secondary ring-1 ring-inset ring-border-subtle">
              {item.statusBadge}
            </span>
          ) : null}
        </>
      )}
    </Link>
  );

  if (!collapsed) return link;

  return (
    <Tooltip
      side="bottom"
      content={
        unreadBadge
          ? `${item.label} (${unreadBadge} unread)`
          : item.statusBadge
            ? `${item.label} (${item.statusBadge})`
            : item.label
      }
      className="left-full top-1/2 ml-2 mt-0 -translate-x-0 -translate-y-1/2"
    >
      {link}
    </Tooltip>
  );
}

function SidebarContent({
  user,
  organizationName,
  isOrganizationLoading,
  pathname,
  searchParams,
  collapsed,
  unreadBadge,
  onNavigate,
  onSignOut,
}: {
  user: UserRead;
  organizationName: string | null;
  isOrganizationLoading: boolean;
  pathname: string;
  searchParams: URLSearchParams | null;
  collapsed: boolean;
  unreadBadge: string | null;
  onNavigate?: () => void;
  onSignOut: () => void;
}) {
  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.roles || item.roles.includes(user.role)
  );
  const firstName = getFirstName(user);
  const profileLabel = firstName ?? "Account";
  const profileInitial = getFirstNameInitial(firstName);

  const signOutButton = (
    <button
      type="button"
      onClick={onSignOut}
      aria-label={collapsed ? "Sign out" : undefined}
      className={cn(
        "flex cursor-pointer items-center rounded-[var(--radius-control)] text-sm font-medium text-danger-600 transition-[background-color,color] duration-[var(--hl-duration-fast)] ease-[var(--hl-ease)] hover:bg-danger-50 hover:text-danger-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-danger)]",
        collapsed
          ? "mx-auto h-10 w-10 justify-center"
          : "w-full gap-2.5 px-3 py-2"
      )}
    >
      <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
      {collapsed ? null : <span className="truncate">Sign Out</span>}
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-surface">
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-border-subtle",
          collapsed ? "justify-center px-2" : "px-5"
        )}
      >
        <Link
          href="/dashboard"
          onClick={onNavigate}
          className="rounded-[var(--radius-control)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
        >
          <BrandLogo collapsed={collapsed} showTagline={!collapsed} />
        </Link>
      </div>

      <nav
        aria-label="Primary navigation"
        className="sidebar-scroll min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-3 py-4"
      >
        {NAV_SECTIONS.map((section) => {
          const items = visibleItems.filter(
            (item) => item.group === section.id
          );
          if (items.length === 0) return null;
          return (
            <div key={section.id} className="space-y-1">
              {collapsed ? (
                <div
                  className="mx-auto mb-2 h-px w-6 bg-border-subtle"
                  aria-hidden="true"
                />
              ) : (
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-text-muted">
                  {section.title}
                </p>
              )}
              {items.map((item) => (
                <SidebarLink
                  key={item.id}
                  item={item}
                  isActive={isNavItemActive(item, pathname, searchParams)}
                  collapsed={collapsed}
                  unreadBadge={item.id === "notifications" ? unreadBadge : null}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          );
        })}

        <div className="space-y-1 border-t border-border-subtle pt-4">
          {collapsed ? null : (
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-text-muted">
              Account
            </p>
          )}
          {collapsed ? (
            <Tooltip
              side="bottom"
              content="Sign Out"
              className="left-full top-1/2 ml-2 mt-0 -translate-x-0 -translate-y-1/2"
            >
              {signOutButton}
            </Tooltip>
          ) : (
            signOutButton
          )}
        </div>
      </nav>

      {collapsed ? null : (
        <div className="shrink-0 border-t border-border-subtle p-3.5">
          <div className="flex items-center gap-2.5 rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle px-3 py-2.5">
            <span
              aria-hidden="true"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200"
            >
              {profileInitial}
            </span>
            <div className="min-w-0 flex-1">
              <p
                className="truncate text-xs font-semibold text-text-primary"
                title={profileLabel}
              >
                {profileLabel}
              </p>
              {isOrganizationLoading ? (
                <p className="truncate text-[11px] text-text-muted">
                  Loading workspace...
                </p>
              ) : (
                <p
                  className="truncate text-[11px] text-text-secondary"
                  title={organizationName ?? "Organization unavailable"}
                >
                  {organizationName ?? "Organization unavailable"}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function Sidebar({
  user,
  collapsed,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { logout } = useAuth();
  const { unreadCount } = useNotifications();
  const unreadBadge = formatUnreadBadge(unreadCount);
  const workspaceOrg = useWorkspaceOrganization();
  const [fallbackOrgName, setFallbackOrgName] = React.useState<string | null>(
    null
  );
  const [isFallbackOrgLoading, setIsFallbackOrgLoading] = React.useState(
    !workspaceOrg.provided
  );

  React.useEffect(() => {
    if (workspaceOrg.provided) return;
    const controller = new AbortController();
    setIsFallbackOrgLoading(true);
    setFallbackOrgName(null);

    authApi
      .account(controller.signal)
      .then((account) => {
        if (controller.signal.aborted) return;
        const name = account?.organization?.name?.trim() ?? "";
        setFallbackOrgName(name || null);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setFallbackOrgName(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsFallbackOrgLoading(false);
        }
      });

    return () => controller.abort();
  }, [workspaceOrg.provided, user.id, user.org_id]);

  const organizationName = workspaceOrg.provided
    ? workspaceOrg.organizationName
    : fallbackOrgName;
  const isOrganizationLoading = workspaceOrg.provided
    ? workspaceOrg.isOrganizationLoading
    : isFallbackOrgLoading;

  const mobileDrawerRef = React.useRef<HTMLElement>(null);
  const mobileCloseBtnRef = React.useRef<HTMLButtonElement>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    if (!mobileOpen) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    mobileCloseBtnRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseMobile();
        return;
      }
      if (event.key !== "Tab" || !mobileDrawerRef.current) return;
      const focusable = Array.from(
        mobileDrawerRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => !el.hasAttribute("aria-hidden"));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [mobileOpen, onCloseMobile]);

  function handleSignOut() {
    onCloseMobile();
    logout();
    router.replace("/login");
  }

  return (
    <>
      {/* Desktop persistent collapsible sidebar */}
      <aside
        data-collapsed={collapsed ? "true" : "false"}
        className={cn(
          "hidden shrink-0 border-r border-border-subtle bg-surface transition-[width] duration-[var(--hl-duration-base)] ease-[var(--hl-ease)] lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:h-dvh lg:flex-col lg:overflow-hidden",
          collapsed ? "w-[72px]" : "w-64"
        )}
      >
        <SidebarContent
          user={user}
          organizationName={organizationName}
          isOrganizationLoading={isOrganizationLoading}
          pathname={pathname}
          searchParams={searchParams}
          collapsed={collapsed}
          unreadBadge={unreadBadge}
          onSignOut={handleSignOut}
        />
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside
            ref={mobileDrawerRef}
            className="fixed inset-y-0 left-0 flex h-dvh w-72 max-w-[85vw] flex-col overflow-hidden border-r border-border-subtle bg-surface shadow-[var(--shadow-dialog)]"
          >
            <button
              ref={mobileCloseBtnRef}
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="absolute right-3 top-4 z-10 cursor-pointer rounded-[var(--radius-control)] p-1.5 text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            <SidebarContent
              user={user}
              organizationName={organizationName}
              isOrganizationLoading={isOrganizationLoading}
              pathname={pathname}
              searchParams={searchParams}
              collapsed={false}
              unreadBadge={unreadBadge}
              onNavigate={onCloseMobile}
              onSignOut={handleSignOut}
            />
          </aside>
        </div>
      ) : null}
    </>
  );
}
