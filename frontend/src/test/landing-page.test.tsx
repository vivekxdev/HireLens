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

  it("renders the hero, features, how it works, product preview, security, and CTA sections", () => {
    const { container } = render(<HomePage />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /hire with clarity,\s*not guesswork\./i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /everything you need to move from resume to decision/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /a clearer path from applications to shortlist/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /see how every match earns its score/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /built for confidential hiring data/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /ready to see the evidence behind your next hire/i,
      })
    ).toBeInTheDocument();

    expect(
      screen.getByRole("img", {
        name: /illustrative hirelens product preview/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/illustrative product preview with sample data/i)
    ).toBeInTheDocument();

    for (const id of ["features", "how-it-works", "product", "security"]) {
      expect(container.querySelector(`#${id}`)).toBeInTheDocument();
    }
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector("#main-content")).toBeInTheDocument();
  });

  it("provides skip navigation and section navigation links", () => {
    render(<HomePage />);

    expect(
      screen.getByRole("link", { name: /skip to main content/i })
    ).toHaveAttribute("href", "#main-content");

    const banner = screen.getByRole("banner");
    expect(
      within(banner).getByRole("link", { name: "HireLens home" })
    ).toHaveAttribute("href", "/");

    const primaryNav = screen.getByRole("navigation", {
      name: "Primary navigation",
    });
    expect(
      within(primaryNav).getByRole("link", { name: "Features" })
    ).toHaveAttribute("href", "#features");
    expect(
      within(primaryNav).getByRole("link", { name: "How it works" })
    ).toHaveAttribute("href", "#how-it-works");
    expect(
      within(primaryNav).getByRole("link", { name: "Product" })
    ).toHaveAttribute("href", "#product");
    expect(
      within(primaryNav).getByRole("link", { name: "Security" })
    ).toHaveAttribute("href", "#security");
  });

  it("routes Get Started and Sign in actions to registration and login", () => {
    render(<HomePage />);

    const getStartedLinks = screen.getAllByRole("link", {
      name: /^get started$/i,
    });
    const signInLinks = screen.getAllByRole("link", { name: /^sign in$/i });

    expect(getStartedLinks.length).toBeGreaterThanOrEqual(3);
    expect(signInLinks.length).toBeGreaterThanOrEqual(3);

    for (const link of getStartedLinks) {
      expect(link).toHaveAttribute("href", "/register");
    }
    for (const link of signInLinks) {
      expect(link).toHaveAttribute("href", "/login");
    }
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
      within(mobileNav).getByRole("link", { name: "How it works" })
    ).toHaveAttribute("href", "#how-it-works");
    expect(
      within(mobileNav).getByRole("link", { name: "Security" })
    ).toHaveAttribute("href", "#security");

    const mobilePanel = mobileNav.parentElement;
    expect(mobilePanel).not.toBeNull();
    expect(
      within(mobilePanel as HTMLElement).getByRole("link", { name: /^sign in$/i })
    ).toHaveAttribute("href", "/login");
    expect(
      within(mobilePanel as HTMLElement).getByRole("link", {
        name: /^get started$/i,
      })
    ).toHaveAttribute("href", "/register");

    await user.keyboard("{Escape}");

    expect(
      screen.queryByRole("navigation", { name: "Mobile navigation" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open navigation menu" })
    ).toHaveFocus();
  });

  it("renders accessible progress bars in the product showcase", () => {
    render(<HomePage />);

    expect(
      screen.getByRole("progressbar", {
        name: /required skills: 92 out of 100/i,
      })
    ).toHaveAttribute("aria-valuenow", "92");
    expect(
      screen.getByRole("progressbar", {
        name: /relevant experience: 86 out of 100/i,
      })
    ).toHaveAttribute("aria-valuenow", "86");
    expect(
      screen.getByRole("progressbar", {
        name: /education & certifications: 74 out of 100/i,
      })
    ).toHaveAttribute("aria-valuenow", "74");
  });

  it("renders footer navigation to sections and account routes", () => {
    render(<HomePage />);

    const footer = screen.getByRole("contentinfo");
    const footerNav = within(footer).getByRole("navigation", {
      name: "Footer navigation",
    });

    expect(
      within(footerNav).getByRole("link", { name: "Features" })
    ).toHaveAttribute("href", "#features");
    expect(
      within(footerNav).getByRole("link", { name: "Product preview" })
    ).toHaveAttribute("href", "#product");
    expect(
      within(footerNav).getByRole("link", { name: "Create an account" })
    ).toHaveAttribute("href", "/register");
    expect(
      within(footerNav).getByRole("link", { name: "Sign in" })
    ).toHaveAttribute("href", "/login");
  });
});
