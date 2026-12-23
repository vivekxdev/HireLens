import * as React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AuthLayout from "@/app/(auth)/layout";
import ForgotPasswordPage, {
  metadata as forgotPasswordMetadata,
} from "@/app/(auth)/forgot-password/page";
import ResetPasswordPage, {
  metadata as resetPasswordMetadata,
} from "@/app/(auth)/reset-password/page";
import { metadata as verifyEmailMetadata } from "@/app/(auth)/verify-email/page";
import { AuthFormSkeleton } from "@/components/auth/auth-form-skeleton";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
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

describe("Auth journey layout and recovery entry", () => {
  it("renders home navigation, brand highlights, and the page content slot", () => {
    render(
      <AuthLayout>
        <div>Auth content placeholder</div>
      </AuthLayout>
    );

    const homeLinks = screen.getAllByRole("link", { name: "HireLens home" });
    expect(homeLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of homeLinks) {
      expect(link).toHaveAttribute("href", "/");
    }
    expect(
      screen.getByRole("link", { name: /back to home/i })
    ).toHaveAttribute("href", "/");
    expect(screen.getByRole("main")).toHaveTextContent(
      "Auth content placeholder"
    );
    expect(
      screen.getByText("Screen candidates with clarity, not guesswork.")
    ).toBeInTheDocument();
    expect(screen.getByText("Structured resume extraction")).toBeInTheDocument();
  });

  it("renders the forgot-password page with metadata and return navigation", () => {
    expect(forgotPasswordMetadata.title).toBe("Forgot password");

    render(<ForgotPasswordPage />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /reset your password/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /back to sign in/i })
    ).toHaveAttribute("href", "/login");
  });

  it("renders the reset-password page with metadata and return navigation", () => {
    expect(resetPasswordMetadata.title).toBe("Reset password");

    render(<ResetPasswordPage />);

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /set a new password/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /back to sign in/i })
    ).toHaveAttribute("href", "/login");
  });

  it("exposes verify-email metadata for the new verification route", () => {
    expect(verifyEmailMetadata.title).toBe("Verify email");
  });

  it("renders a presentational loading skeleton for auth forms", () => {
    const { container } = render(<AuthFormSkeleton />);

    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(
      0
    );
  });
});
