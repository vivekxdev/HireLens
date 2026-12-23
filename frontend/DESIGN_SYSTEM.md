# HireLens Design System & Complete UI Transformation

**Current status:** Complete frontend UI transformation finished and verified across all 22 routes and shared components.

## Design System Tokens (`src/app/globals.css`)
- **Theme:** Premium Light SaaS (Linear / Stripe / enterprise ATS inspired)
- **Canvas & Surfaces:** `bg-canvas` (`#F8FAFC`), `bg-surface` (`#FFFFFF`), `bg-surface-subtle`, `bg-surface-muted`, `bg-surface-hover`
- **Brand & Secondary Accents:** Indigo (`brand-50`..`brand-950`, primary `#4F46E5`), Violet (`accent-50`..`accent-700`)
- **Typography:** Inter (`font-sans`), navy/slate hierarchy (`text-text-primary`, `text-text-body`, `text-text-secondary`, `text-text-muted`), `tabular-nums` for metrics and timestamps
- **Borders & Radii:** `border-border-subtle`, `border-border-default`, `border-border-strong`, `border-border-focus`; `10px` controls (`--radius-control`), `12px` cards (`--radius-card`), `14px` dialogs (`--radius-dialog`)
- **Semantic Status:** Emerald (`success-*`), Amber (`warning-*`), Red (`danger-*`), Sky (`info-*`)
- **Elevation:** Restrained shadows (`--shadow-xs`, `--shadow-card`, `--shadow-card-hover`, `--shadow-popover`, `--shadow-dialog`)
- **Accessibility:** Consistent focus rings (`--hl-ring-brand`, `--hl-ring-danger`), keyboard navigation, reduced-motion support, WCAG-aligned tooltips/dialogs

## Module-by-Module Status (All Routes Unified)
| Module | Routes | Status | Notes |
| --- | --- | --- | --- |
| Auth & Redirect | `/`, `/login`, `/register` | Complete | Semantic tokens, validation, double-submit guards, post-register auto-login, dark-navy hero contrast panel |
| Application Shell | `(app)/layout.tsx`, `Sidebar`, `Header` | Complete | Collapsible desktop sidebar, mobile drawer, breadcrumbs, global search dialog, user menu, logout |
| Overview Dashboard | `/dashboard` | Complete | Personalized greeting, real org-wide KPIs, status breakdown, recent jobs/candidates, honest unavailable notes |
| Jobs Management | `/jobs`, `/jobs/new`, `/jobs/[jobId]`, `/jobs/[jobId]/edit` | Complete | Active/Closed tabs, search/filters/sorting/pagination, `JobForm`, `SkillsEditor`, archive dialog, `ErrorState` |
| AI Matching | `/jobs/[jobId]/matches` | Complete | Configured vs. applied weights, raw vs. weighted breakdown, direct/inferred evidence, comparison dialog, match detail dialog |
| Candidates | `/candidates`, `/candidates/[candidateId]` | Complete | Shared `Table`, honest `StatCard` strip, brand-accent header, `ResumeProfileView` section cards, workflow panel |
| Resume Management | `/resumes`, `/resumes/[resumeId]` | Complete | Shared `Table`, honest `StatCard` strip, upload dropzone dialog, processing/extraction metadata, `ErrorState` |
| Recruiter Workflow & Shortlists | `/shortlists`, embedded panels | Complete | Explicit shortlist/decision/status actions, confirmation dialogs, immutable transition history timeline |
| Team Management | `/settings/team` | Complete | Admin-only user provisioning (`POST /users`) with shared `Select`, validation, and role badges |
| My Profile | `/profile` | Complete | Read-only authenticated user details (`GET /auth/me`) |
| Help Center | `/help` | Complete | Interactive guide cards linking to live workspace modules |
| Interviews & Feedback | `/interviews` | Honest Placeholder | Coming Soon — no backend interviews/feedback API |
| Analytics | `/analytics` | Honest Placeholder | Coming Soon — no org-wide analytics API |
| Templates | `/templates` | Honest Placeholder | Coming Soon — no job/outreach templates API |
| Notifications | `/notifications` | Honest Placeholder | Coming Soon — no notifications API |

## Known Backend Limitations (Never Fabricated)
- `GET /api/v1/candidates` (`CandidateSummary`) omits experience duration and application/workflow status; list table shows `—` with an honest tooltip directing recruiters to the candidate profile.
- Dedicated org-wide Shortlisted, Hired, Recent Activity, Extracted/Processing Resume, and Analytics endpoints do not exist; secondary `StatCard`s on `/candidates` and `/resumes` explicitly label counts as current-page scoped.
- Soft-archived jobs are excluded by `GET /api/v1/jobs` and therefore do not appear in Closed Jobs or the Job filter dropdowns.
- Match-status filtering remains current-page-only (no backend `match_status` query parameter).
- No bulk candidate selection endpoint exists, so row checkboxes were omitted from `/candidates` and `/resumes`.
- Interviews & Feedback, Analytics, Templates, and Notifications remain honest `ComingSoonPage` placeholders with zero fake data or non-functional action buttons.
- Intentional remaining `slate-*` classes exist only in: `(auth)/layout.tsx` (dark-navy hero panel text contrast), `button.tsx`/`dialog.tsx`/`sidebar.tsx` (dark backdrop/hover overlays), `recruitment-overview-card.tsx` (neutral progress bar fills), and `skeleton.tsx` (pulse shimmer base).

## Verification Notes
- Frontend-only changes; backend (`backend/`), migrations, API contracts, auth logic, and root `.env` remain untouched.
- Never run `next dev` and `next build` simultaneously against the same `frontend/.next` directory.
