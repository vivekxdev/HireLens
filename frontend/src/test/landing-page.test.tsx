import * as React from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HomePage, { metadata } from "@/app/page";

let authStatus: "loading" | "authenticated" | "unauthenticated" =
  "unauthenticated";

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({ status: authStatus }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.ComponentProps<"a"> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("Public landing page", () => {
  beforeEach(() => {
    authStatus = "unauthenticated";
  });

  it("defines public homepage metadata", () => {
    expect(metadata.title).toEqual({
      absolute: "HireLens — Evidence-backed AI recruiting",
    });
    expect(metadata.description).toMatch(/structured candidate profiles/i);
  });

  it("renders the minimal hero and interactive product preview without removed sections", () => {
    const { container } = render(<HomePage />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /smarter hiring\.\s*better decisions\./i,
      })
    ).toBeInTheDocument();

    expect(
      screen.getByText(/illustrative product preview with sample data/i)
    ).toBeInTheDocument();

    // Confirm the three unwanted sections are completely removed
    expect(
      screen.queryByRole("heading", {
        name: /built for clarity across every stage/i,
      })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {
        name: /from resume to decision in three steps/i,
      })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", {
        name: /ready to bring clarity to hiring/i,
      })
    ).not.toBeInTheDocument();

    expect(container.querySelector("#features")).not.toBeInTheDocument();
    expect(container.querySelector("#how-it-works")).not.toBeInTheDocument();
    expect(container.querySelector("#product")).toBeInTheDocument();
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector("#main-content")).toBeInTheDocument();
  });

  it("provides skip navigation and clean header branding without dead section links", () => {
    render(<HomePage />);

    expect(
      screen.getByRole("link", { name: /skip to main content/i })
    ).toHaveAttribute("href", "#main-content");

    const banner = screen.getByRole("banner");
    expect(
      within(banner).getByRole("link", { name: "HireLens home" })
    ).toHaveAttribute("href", "/");
    expect(
      within(banner).queryByRole("link", { name: "Features" })
    ).not.toBeInTheDocument();
    expect(
      within(banner).queryByRole("link", { name: "How it works" })
    ).not.toBeInTheDocument();
  });

  it("routes Get Started, Explore Platform, and Sign in actions properly", () => {
    render(<HomePage />);

    const getStartedLinks = screen.getAllByRole("link", {
      name: /^get started$/i,
    });
    const signInLinks = screen.getAllByRole("link", { name: /^sign in$/i });

    expect(getStartedLinks).toHaveLength(3);
    expect(signInLinks).toHaveLength(2);

    for (const link of getStartedLinks) {
      expect(link).toHaveAttribute("href", "/register");
    }
    for (const link of signInLinks) {
      expect(link).toHaveAttribute("href", "/login");
    }

    expect(
      screen.getByRole("link", { name: /^explore platform$/i })
    ).toHaveAttribute("href", "#product");
  });

  it("shows an Open dashboard action in the header for authenticated users", () => {
    authStatus = "authenticated";
    render(<HomePage />);

    const banner = screen.getByRole("banner");
    expect(
      within(banner).getByRole("link", { name: /open dashboard/i })
    ).toHaveAttribute("href", "/dashboard");
    expect(
      within(banner).queryByRole("link", { name: /^sign in$/i })
    ).not.toBeInTheDocument();
    expect(
      within(banner).queryByRole("link", { name: /^get started$/i })
    ).not.toBeInTheDocument();
  });

  it("opens the mobile navigation menu and closes it with Escape", async () => {
    const user = userEvent.setup();
    render(<HomePage />);

    const openButton = screen.getByRole("button", {
      name: "Open navigation menu",
    });
    expect(openButton).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("navigation", { name: "Mobile navigation" })
    ).not.toBeInTheDocument();

    await user.click(openButton);

    const closeButton = screen.getByRole("button", {
      name: "Close navigation menu",
    });
    expect(closeButton).toHaveAttribute("aria-expanded", "true");

    const mobileNav = screen.getByRole("navigation", {
      name: "Mobile navigation",
    });
    expect(
      within(mobileNav).getByRole("link", { name: /^sign in$/i })
    ).toHaveAttribute("href", "/login");
    expect(
      within(mobileNav).getByRole("link", { name: /^get started$/i })
    ).toHaveAttribute("href", "/register");

    await user.keyboard("{Escape}");

    expect(
      screen.queryByRole("navigation", { name: "Mobile navigation" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open navigation menu" })
    ).toHaveFocus();
  });

  it("supports interactive showcase tabs and candidate evidence switching", async () => {
    const user = userEvent.setup();
    render(<HomePage />);

    expect(
      screen.getByRole("progressbar", {
        name: /required skills: 92 out of 100/i,
      })
    ).toHaveAttribute("aria-valuenow", "92");

    await user.click(screen.getByRole("button", { name: /daniel okafor/i }));
    expect(
      screen.getByRole("progressbar", {
        name: /required skills: 84 out of 100/i,
      })
    ).toHaveAttribute("aria-valuenow", "84");

    await user.click(screen.getByRole("tab", { name: /resume screening/i }));
    expect(
      await screen.findByText(/maya_chen_resume\.pdf/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /recruiter workflow/i }));
    expect(
      await screen.findByText(/candidate decision timeline/i)
    ).toBeInTheDocument();
  });

  it("renders a minimal footer with account links only", () => {
    render(<HomePage />);

    const footer = screen.getByRole("contentinfo");
    const footerNav = within(footer).getByRole("navigation", {
      name: "Footer navigation",
    });

    expect(
      within(footerNav).getByRole("link", { name: "Sign in" })
    ).toHaveAttribute("href", "/login");
    expect(
      within(footerNav).getByRole("link", { name: "Get Started" })
    ).toHaveAttribute("href", "/register");
    expect(
      within(footerNav).queryByRole("link", { name: "Features" })
    ).not.toBeInTheDocument();
    expect(
      within(footerNav).queryByRole("link", { name: "How it works" })
    ).not.toBeInTheDocument();
  });
});
