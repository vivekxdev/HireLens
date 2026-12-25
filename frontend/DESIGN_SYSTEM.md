# HireLens Design System

**Theme:** Light, minimal, high-craft B2B SaaS  
**Primary accent:** Indigo `#4F46E5`  
**Background:** White `#FFFFFF` and soft neutral `#FAFAFC`  
**Typography:** `Inter` loaded via `next/font/google` (`--font-inter`)  
**Icons:** `lucide-react`  
**Motion:** `motion` (`motion/react`) with global `<MotionConfig reducedMotion="user">`

---

## Component Architecture (Honest Inventory)

- **`src/components/ui/`** — 26 custom Tailwind CSS v4 primitives modeled after shadcn/ui API conventions (`Button`, `Input`, `Label`, `Card`, `Dialog`, `ConfirmDialog`, `Select`, `Checkbox`, `Tooltip`, `Badge`, `Avatar`, `Table`, `Skeleton`, `Pagination`, `Alert`, `Toast`, `Breadcrumbs`, etc.). **Note:** `@radix-ui/*` packages and a `components.json` CLI setup are **not** currently installed; components are lightweight, accessible native HTML/React implementations styled with project CSS tokens.
- **`src/components/magicui/`** — Magic UI–inspired visual primitives built with SVG, CSS tokens, and GPU animations:
  - `grid-pattern.tsx` — subtle architectural hairline grid with radial fade mask.
  - `border-beam.tsx` — traveling hairline border highlight (`offset-path`), paused under reduced motion.
  - `animated-shiny-text.tsx` — subtle metallic sheen for compact eyebrow labels.
- **`src/components/reactbits/`** — React Bits–inspired interaction primitives powered by `motion/react`:
  - `blur-text.tsx` — crisp word-by-word entrance text.

---

## Design Tokens (`src/app/globals.css`)

### Color Palette

| Token | Value | Description |
|---|---|---|
| `--color-brand-50` | `#eef2ff` | Brand background tint |
| `--color-brand-100` | `#e0e7ff` | Brand light |
| `--color-brand-200` | `#c7d2fe` | Brand border accent |
| `--color-brand-500` | `#6366f1` | Focus border accent |
| `--color-brand-600` | `#4f46e5` | **Primary indigo** |
| `--color-brand-700` | `#4338ca` | Primary hover |
| `--color-brand-800` | `#3730a3` | Primary active |
| `--color-brand-950` | `#1e1b4b` | Deep brand ink |

### Surfaces & Borders

| Token | Value | Description |
|---|---|---|
| `--color-canvas` | `#fafafc` | Soft neutral page background |
| `--color-surface` | `#ffffff` | Card, input, and header surface |
| `--color-surface-subtle` | `#f8fafc` | Subtle inset surface |
| `--color-surface-muted` | `#f1f5f9` | Muted pill / hover track |
| `--color-border-subtle` | `#e2e8f0` | Hairline border |
| `--color-border-strong` | `#cbd5e1` | Hover hairline border |
| `--color-border-focus` | `#6366f1` | Focused input border |

### Text Hierarchy

| Token | Value | Description |
|---|---|---|
| `--color-text-primary` | `#0f172a` | Primary charcoal/navy headings |
| `--color-text-body` | `#334155` | Body copy |
| `--color-text-secondary` | `#64748b` | Supporting labels & descriptions |
| `--color-text-muted` | `#94a3b8` | Placeholders & subtle metadata |

### Semantic Status

| Token | Value | Usage |
|---|---|---|
| `--color-success-50` / `600` / `700` | `#ecfdf5` / `#059669` / `#047857` | Verified, matched, positive status |
| `--color-warning-50` / `600` / `800` | `#fffbeb` / `#d97706` / `#92400e` | Caution, pending review |
| `--color-danger-50` / `600` / `700` | `#fef2f2` / `#dc2626` / `#b91c1c` | Validation and API errors |
| `--color-info-50` / `600` / `700` | `#f0f9ff` / `#0284c7` / `#0369a1` | Informational notices |

---

## Typography

- **Font family:** `var(--font-inter)` (`Inter`, loaded via `next/font/google` in `src/app/layout.tsx`, weights `400`, `500`, `600`, `700`, `display: "swap"`).
- **Tabular numerals:** Always use `tabular-nums` for match scores, percentages, timers, and OTP digits.
- **Tight display tracking:** `-0.035em` on hero H1, `-0.03em` on section H2, `-0.025em` on auth headings.

---

## Radii & Shadows

| Token | Value | Usage |
|---|---|---|
| `--radius-control` | `0.625rem` (10px) | Buttons, inputs, selects, alerts |
| `--radius-card` | `0.75rem` (12px) | Cards, panels, tables |
| `--radius-dialog` | `0.875rem` (14px) | Modals, dialogs, showcase frame |
| `--radius-pill` | `9999px` | Badges, eyebrow pills, segmented toggles |

| Shadow | Value |
|---|---|
| `--shadow-xs` | `0 1px 2px 0 rgb(15 23 42 / 0.04)` |
| `--shadow-card` | `0 1px 2px 0 rgb(15 23 42 / 0.03), 0 1px 3px 0 rgb(15 23 42 / 0.05)` |
| `--shadow-card-hover` | `0 2px 6px -1px rgb(15 23 42 / 0.06), 0 4px 12px -2px rgb(15 23 42 / 0.06)` |
| `--shadow-popover` | `0 8px 24px -4px rgb(15 23 42 / 0.1), 0 2px 6px -2px rgb(15 23 42 / 0.06)` |
| `--shadow-dialog` | `0 20px 48px -12px rgb(15 23 42 / 0.14), 0 4px 16px -4px rgb(15 23 42 / 0.06)` |

---

## Component Sizes & Focus States

- **Input height:** Default `h-10` (**40px**) with `px-3.5` padding.
- **Button heights:** `sm` `h-8` (32px), `md` `h-10` (40px), `lg` `h-11` (44px), `icon` `h-9 w-9` (36px).
- **Focus ring:** `focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--hl-ring-brand)]` (Tailwind `focus:ring-4 focus:ring-[var(--hl-ring-brand)]` on inputs).

---

## Layout Conventions

### Public Landing Page (`/`)
- Sticky translucent top navbar (`LandingHeader`) with `HireLens` branding, `Sign in` / `Get Started` actions (or `Open dashboard` when authenticated), and working mobile drawer with Escape close.
- Minimal single-focus layout: Hero + Interactive Product Showcase (`#product`) → single-row Footer (`LandingFooter` with `Sign in` and `Get Started`).
- No redundant marketing sections, fake testimonials, fake customer logos, fake statistics, or pricing tables.

### Authentication Pages (`/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`)
- **Single centered column** (`max-w-[420px]`) over a subtle `GridPattern` background.
- `BrandLogo` centered above the card, subtle `Back to home` link in top-left, minimal single-line footer at bottom.
- **Single elevated card** owned by `(auth)/layout.tsx` — inner auth forms must **never** render a second nested card border!
- No split-screen or marketing side panel.
