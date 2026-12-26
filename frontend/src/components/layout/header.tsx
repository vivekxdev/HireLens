"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Briefcase,
  ChevronDown,
  HelpCircle,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  User as UserIcon,
  UserCircle,
  Users,
} from "lucide-react";
import {
  Breadcrumbs,
  Button,
  Dialog,
  Input,
  Tooltip,
} from "@/components/ui";
import { buildShellBreadcrumbs } from "@/components/layout/nav-config";
import { NotificationsDropdown } from "@/components/notifications/notifications-dropdown";
import { useAuth } from "@/lib/auth/auth-context";
import type { UserRead } from "@/lib/types/api";
import {
  formatDate,
  getFirstName,
  getFirstNameInitial,
} from "@/lib/utils";

interface HeaderProps {
  user: UserRead;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenMobileMenu: () => void;
}

export function Header({
  user,
  collapsed,
  onToggleCollapse,
  onOpenMobileMenu,
}: HeaderProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { logout } = useAuth();

  const [menuOpen, setMenuOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const menuRef = React.useRef<HTMLDivElement>(null);
  const menuTriggerRef = React.useRef<HTMLButtonElement>(null);
  const menuPanelRef = React.useRef<HTMLDivElement>(null);

  const breadcrumbs = buildShellBreadcrumbs(pathname, searchParams);
  const firstName = getFirstName(user);
  const profileLabel = firstName ?? "Account";
  const profileInitial = getFirstNameInitial(firstName);

  React.useEffect(() => {
    if (!menuOpen) return;
    const getItems = () =>
      Array.from(
        menuPanelRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []
      );
    const initialItems = getItems();
    initialItems[0]?.focus();

    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
        return;
      }
      const items = getItems();
      if (items.length === 0) return;
      const currentIndex = items.findIndex(
        (el) => el === document.activeElement
      );
      if (event.key === "ArrowDown") {
        event.preventDefault();
        const next = currentIndex < items.length - 1 ? currentIndex + 1 : 0;
        items[next]?.focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        const prev = currentIndex > 0 ? currentIndex - 1 : items.length - 1;
        items[prev]?.focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        items[0]?.focus();
      } else if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1]?.focus();
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  function handleSignOut() {
    setMenuOpen(false);
    logout();
    router.replace("/login");
  }

  function handleSearchNavigate(target: "candidates" | "jobs") {
    const trimmed = searchQuery.trim();
    const qs = trimmed ? `?search=${encodeURIComponent(trimmed)}` : "";
    const path =
      target === "jobs"
        ? `/jobs${qs}`
        : `/candidates${qs}`;
    setSearchOpen(false);
    setSearchQuery("");
    router.push(path);
  }

  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface/95 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      {/* Left: sidebar toggles + breadcrumbs */}
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border border-border-subtle text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)] lg:hidden"
        >
          <Menu className="h-4.5 w-4.5" aria-hidden="true" />
        </button>

        <Tooltip
          side="bottom"
          content={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-pressed={collapsed}
            className="hidden h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border border-transparent text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:border-border-subtle hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)] lg:inline-flex"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </Tooltip>

        <div className="min-w-0 overflow-hidden">
          <Breadcrumbs items={breadcrumbs} />
        </div>
      </div>

      {/* Right: search entry, notifications, help, user menu */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label="Search jobs or candidates"
          className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-border-subtle bg-surface-subtle px-2.5 text-xs font-medium text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:border-border-strong hover:bg-surface hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)] sm:px-3"
        >
          <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Search...</span>
        </button>

        <NotificationsDropdown />

        <Tooltip side="bottom" content="Help Center">
          <Link
            href="/help"
            aria-label="Help Center"
            className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] text-text-secondary transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]"
          >
            <HelpCircle className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Tooltip>

        <div className="mx-1 hidden h-5 w-px bg-border-subtle sm:block" aria-hidden="true" />

        <div className="relative" ref={menuRef}>
          <button
            ref={menuTriggerRef}
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            aria-label="Account menu"
            className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-transparent px-1.5 py-1 text-left transition-colors duration-[var(--hl-duration-fast)] hover:border-border-subtle hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)] sm:px-2"
          >
            <span
              aria-hidden="true"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[11px] font-semibold text-brand-700 ring-1 ring-inset ring-brand-200"
            >
              {profileInitial}
            </span>
            <span className="hidden max-w-[140px] truncate text-sm font-medium leading-tight text-text-primary md:inline">
              {profileLabel}
            </span>
            <ChevronDown
              className="hidden h-3.5 w-3.5 text-text-muted md:block"
              aria-hidden="true"
            />
          </button>

          {menuOpen ? (
            <div
              ref={menuPanelRef}
              role="menu"
              aria-label="Account menu"
              className="absolute right-0 mt-2 w-72 origin-top-right rounded-[var(--radius-dialog)] border border-border-subtle bg-surface p-1.5 shadow-[var(--shadow-popover)]"
            >
              <div className="border-b border-border-subtle/80 px-3 py-2.5">
                <p className="truncate text-sm font-semibold text-text-primary">
                  {profileLabel}
                </p>
                <p className="mt-0.5 truncate text-xs text-text-secondary">
                  {user.email}
                </p>
                <p className="mt-2 flex items-center gap-1.5 text-[11px] text-text-muted">
                  <UserIcon className="h-3 w-3" aria-hidden="true" />
                  Member since {formatDate(user.created_at)}
                </p>
              </div>

              <div className="py-1">
                <Link
                  href="/profile"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-sm text-text-body transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-hover hover:text-text-primary"
                >
                  <UserCircle className="h-4 w-4 text-text-muted" aria-hidden="true" />
                  My Profile
                </Link>
                <Link
                  href="/settings/account"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-sm text-text-body transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-hover hover:text-text-primary"
                >
                  <Settings className="h-4 w-4 text-text-muted" aria-hidden="true" />
                  Account Settings
                </Link>
                {user.role === "admin" ? (
                  <Link
                    href="/settings/team"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-sm text-text-body transition-colors duration-[var(--hl-duration-fast)] hover:bg-surface-hover hover:text-text-primary"
                  >
                    <ShieldCheck className="h-4 w-4 text-text-muted" aria-hidden="true" />
                    Team Management
                  </Link>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleSignOut}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium text-danger-600 transition-colors duration-[var(--hl-duration-fast)] hover:bg-danger-50 hover:text-danger-700"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Sign out
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* Global search dialog routing to real backend-backed list searches */}
      <Dialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        size="sm"
        title="Search HireLens"
        description="Search across your organization's jobs and candidates."
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            handleSearchNavigate("candidates");
          }}
          className="space-y-4"
        >
          <Input
            id="global-search-query"
            name="query"
            autoFocus
            aria-label="Search query"
            placeholder="Enter a job title, candidate name, or email..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="submit"
              className="flex-1"
              leftIcon={<Users className="h-4 w-4" aria-hidden="true" />}
            >
              Search candidates
            </Button>
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => handleSearchNavigate("jobs")}
              leftIcon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
            >
              Search jobs
            </Button>
          </div>
        </form>
      </Dialog>
    </header>
  );
}
