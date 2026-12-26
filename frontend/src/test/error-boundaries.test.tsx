import * as React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import RootError from "@/app/error";
import GlobalError from "@/app/global-error";
import AppSectionError from "@/app/(app)/error";
import NotFound from "@/app/not-found";

describe("Error boundaries and NotFound", () => {
  it("renders RootError without exposing error messages and invokes reset on retry", async () => {
    const reset = vi.fn();
    const error = Object.assign(new Error("secret db password leak"), {
      digest: "err-123",
    });

    render(<RootError error={error} reset={reset} />);

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByText("Reference: err-123")).toBeInTheDocument();
    expect(screen.queryByText(/secret db password/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /back to home/i })).toHaveAttribute(
      "href",
      "/"
    );

    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("renders AppSectionError with retry and dashboard recovery", async () => {
    const reset = vi.fn();
    render(
      <AppSectionError
        error={new Error("internal stack trace")}
        reset={reset}
      />
    );

    expect(screen.getByText("This view couldn't be loaded")).toBeInTheDocument();
    expect(screen.queryByText(/internal stack trace/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /go to dashboard/i })
    ).toHaveAttribute("href", "/dashboard");

    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("renders GlobalError fallback and supports retry", async () => {
    const reset = vi.fn();
    render(<GlobalError error={new Error("boom")} reset={reset} />);

    expect(
      screen.getByText("HireLens ran into an unexpected error")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /dashboard/i })).toHaveAttribute(
      "href",
      "/dashboard"
    );

    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("renders NotFound with both dashboard and home recovery links", () => {
    render(<NotFound />);

    expect(screen.getByText("Page not found")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /go to dashboard/i })
    ).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("link", { name: /back to home/i })).toHaveAttribute(
      "href",
      "/"
    );
  });
});
