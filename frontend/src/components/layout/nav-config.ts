import type { ComponentType } from "react";
import {
  Archive,
  BarChart3,
  Bell,
  BookmarkCheck,
  Briefcase,
  CalendarClock,
  FileUp,
  HelpCircle,
  LayoutDashboard,
  LayoutTemplate,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCircle,
  Users,
} from "lucide-react";
import type { BreadcrumbItem } from "@/components/ui/breadcrumbs";
import type { UserRole } from "@/lib/types/api";

export type NavGroup = "workspace" | "insights" | "organization";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  matchPath: string;
  matchQuery?: Record<string, string>;
  icon: ComponentType<{ className?: string }>;
  description: string;
  group: NavGroup;
  roles?: UserRole[];
  statusBadge?: string;
}

export const NAV_SECTIONS: Array<{ id: NavGroup; title: string }> = [
  { id: "workspace", title: "Workspace" },
  { id: "insights", title: "Insights & Tools" },
  { id: "organization", title: "Organization" },
];

/**
 * 14 navigable links + Sign Out (15th item rendered as an action button in Sidebar).
 * Unavailable modules link to honest coming-soon placeholder pages with zero fake data.
 */
export const NAV_ITEMS: NavItem[] = [
  /* WORKSPACE */
  {
    id: "overview",
    label: "Overview",
    href: "/dashboard",
    matchPath: "/dashboard",
    icon: LayoutDashboard,
    description: "Recruiting overview and workspace summary",
    group: "workspace",
  },
  {
    id: "active-jobs",
    label: "Active Jobs",
    href: "/jobs?status=open",
    matchPath: "/jobs",
    matchQuery: { status: "open" },
    icon: Briefcase,
    description: "Open jobs accepting candidate resumes",
    group: "workspace",
  },
  {
    id: "closed-jobs",
    label: "Closed Jobs",
    href: "/jobs?status=closed",
    matchPath: "/jobs",
    matchQuery: { status: "closed" },
    icon: Archive,
    description: "Closed jobs no longer accepting resumes",
    group: "workspace",
  },
  {
    id: "candidates",
    label: "Candidates",
    href: "/candidates",
    matchPath: "/candidates",
    icon: Users,
    description: "Talent pool, parsed profiles, and recruiter workflow",
    group: "workspace",
  },
  {
    id: "interviews",
    label: "Interviews & Feedback",
    href: "/interviews",
    matchPath: "/interviews",
    icon: CalendarClock,
    description: "Schedule interviews, track stages, and collect feedback",
    group: "workspace",
  },
  {
    id: "resumes",
    label: "Resume Management",
    href: "/resumes",
    matchPath: "/resumes",
    icon: FileUp,
    description: "Bulk PDF uploads, parsing status, and extractions",
    group: "workspace",
  },
  {
    id: "shortlists",
    label: "Shortlists",
    href: "/shortlists",
    matchPath: "/shortlists",
    icon: BookmarkCheck,
    description: "Browse shortlisted candidates by job",
    group: "workspace",
  },

  /* INSIGHTS & TOOLS */
  {
    id: "analytics",
    label: "Analytics",
    href: "/analytics",
    matchPath: "/analytics",
    icon: BarChart3,
    description: "Real-data hiring funnel, job, and interview analytics",
    group: "insights",
  },
  {
    id: "templates",
    label: "Templates",
    href: "/templates",
    matchPath: "/templates",
    icon: LayoutTemplate,
    description: "Reusable job description, email, and interview templates",
    group: "insights",
  },

  /* ORGANIZATION */
  {
    id: "team",
    label: "Team Management",
    href: "/settings/team",
    matchPath: "/settings/team",
    icon: ShieldCheck,
    description: "Provision recruiter and admin accounts",
    group: "organization",
    roles: ["admin"],
  },
  {
    id: "audit-logs",
    label: "Audit Logs",
    href: "/audit-logs",
    matchPath: "/audit-logs",
    icon: ScrollText,
    description: "Review organization security and activity events",
    group: "organization",
    roles: ["admin"],
  },
  {
    id: "account",
    label: "Account Settings",
    href: "/settings/account",
    matchPath: "/settings/account",
    icon: Settings,
    description: "Account details, password, and active session security",
    group: "organization",
  },
  {
    id: "profile",
    label: "My Profile",
    href: "/profile",
    matchPath: "/profile",
    icon: UserCircle,
    description: "Your account details and organization access",
    group: "organization",
  },
  {
    id: "notifications",
    label: "Notifications",
    href: "/notifications",
    matchPath: "/notifications",
    icon: Bell,
    description: "In-app alerts for interviews, candidates, and jobs",
    group: "organization",
  },
  {
    id: "help",
    label: "Help Center",
    href: "/help",
    matchPath: "/help",
    icon: HelpCircle,
    description: "Platform guides and workflow reference",
    group: "organization",
  },
];

function getQueryParam(
  searchParams: URLSearchParams | string | null | undefined,
  key: string
): string | null {
  if (!searchParams) return null;
  if (typeof searchParams === "string") {
    return new URLSearchParams(searchParams).get(key);
  }
  return searchParams.get(key);
}

export function isNavItemActive(
  item: NavItem,
  pathname: string,
  searchParams?: URLSearchParams | string | null
): boolean {
  const pathMatches =
    pathname === item.matchPath || pathname.startsWith(`${item.matchPath}/`);
  if (!pathMatches) return false;

  if (item.matchQuery) {
    // Nested job routes (/jobs/[id], /jobs/[id]/edit, /jobs/[id]/matches) highlight Active Jobs as parent.
    if (item.id === "active-jobs" && pathname !== "/jobs") {
      return true;
    }
    if (item.id === "closed-jobs" && pathname !== "/jobs") {
      return false;
    }
    const status = getQueryParam(searchParams, "status");
    // Unfiltered /jobs defaults to highlighting Active Jobs as the parent entry.
    if (item.id === "active-jobs" && pathname === "/jobs" && !status) {
      return true;
    }
    return Object.entries(item.matchQuery).every(
      ([key, value]) => getQueryParam(searchParams, key) === value
    );
  }

  return true;
}

export function getNavItemByPathname(
  pathname: string,
  searchParams?: URLSearchParams | string | null
): NavItem | undefined {
  return NAV_ITEMS.find((item) => isNavItemActive(item, pathname, searchParams));
}

export function buildShellBreadcrumbs(
  pathname: string,
  searchParams?: URLSearchParams | string | null
): BreadcrumbItem[] {
  const status = getQueryParam(searchParams, "status");

  if (pathname === "/dashboard" || pathname === "/") {
    return [{ label: "Overview" }];
  }

  if (pathname === "/jobs") {
    if (status === "open") {
      return [{ label: "Workspace" }, { label: "Active Jobs" }];
    }
    if (status === "closed") {
      return [{ label: "Workspace" }, { label: "Closed Jobs" }];
    }
    return [{ label: "Workspace" }, { label: "Jobs" }];
  }

  if (pathname === "/jobs/new") {
    return [
      { label: "Jobs", href: "/jobs?status=open" },
      { label: "New job" },
    ];
  }

  const jobMatch = pathname.match(/^\/jobs\/([^/]+)(?:\/([^/]+))?$/);
  if (jobMatch) {
    const [, jobId, subRoute] = jobMatch;
    const base: BreadcrumbItem[] = [
      { label: "Jobs", href: "/jobs?status=open" },
      { label: "Job details", href: `/jobs/${jobId}` },
    ];
    if (subRoute === "edit") return [...base, { label: "Edit" }];
    if (subRoute === "matches") {
      const tab = getQueryParam(searchParams, "tab");
      return [
        ...base,
        { label: tab === "shortlist" ? "Shortlisted" : "Matched candidates" },
      ];
    }
    return [{ label: "Jobs", href: "/jobs?status=open" }, { label: "Job details" }];
  }

  if (pathname === "/candidates") {
    return [{ label: "Workspace" }, { label: "Candidates" }];
  }
  if (/^\/candidates\/[^/]+$/.test(pathname)) {
    return [
      { label: "Candidates", href: "/candidates" },
      { label: "Candidate profile" },
    ];
  }

  if (pathname === "/resumes") {
    return [{ label: "Workspace" }, { label: "Resume Management" }];
  }
  if (/^\/resumes\/[^/]+$/.test(pathname)) {
    return [
      { label: "Resume Management", href: "/resumes" },
      { label: "Resume details" },
    ];
  }

  const active = getNavItemByPathname(pathname, searchParams);
  if (active) {
    const section = NAV_SECTIONS.find((s) => s.id === active.group);
    return [
      ...(section ? [{ label: section.title }] : []),
      { label: active.label },
    ];
  }

  return [{ label: "Workspace" }];
}
