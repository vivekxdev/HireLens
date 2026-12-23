import * as React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import VerifyEmailPage, {
  metadata as verifyEmailMetadata,
} from "@/app/(auth)/verify-email/page";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";
import { getStoredAccessToken } from "@/lib/api/token-storage";

const replaceMock = vi.fn();
let currentSearch = "";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const RESEND_MESSAGE =
  "If that email address requires verification, a new code has been sent.";

describe("VerifyEmailForm", () => {
  beforeEach(() => {
    replaceMock.mockClear();
    currentSearch = "";
  });

  it("exports verify-email page metadata", () => {
    expect(verifyEmailMetadata.title).toBe("Verify email");
    expect(VerifyEmailPage).toBeTypeOf("function");
  });

  it("prefills the email and validates an empty code", async () => {
    currentSearch = "email=owner%40acme.example.com";
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<VerifyEmailForm />);

    expect(screen.getByLabelText(/work email/i)).toHaveValue(
      "owner@acme.example.com"
    );

    await userEvent.click(
      screen.getByRole("button", { name: /^verify email$/i })
    );

    expect(screen.getByText("Verification code is required.")).toBeInTheDocument();
    expect(screen.getByLabelText(/verification code/i)).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("validates email and six-digit code formats and focuses the first invalid field", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<VerifyEmailForm />);

    await userEvent.click(
      screen.getByRole("button", { name: /^verify email$/i })
    );

    expect(screen.getByText("Email address is required.")).toBeInTheDocument();
    expect(screen.getByText("Verification code is required.")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveFocus();

    await userEvent.type(screen.getByLabelText(/work email/i), "not-an-email");
    await userEvent.type(screen.getByLabelText(/verification code/i), "12ab");
    await userEvent.click(
      screen.getByRole("button", { name: /^verify email$/i })
    );

    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(
      screen.getByText("Enter the 6-digit verification code.")
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sanitizes the code, verifies the email, and redirects with a safe next path", async () => {
    currentSearch =
      "email=owner%40acme.example.com&next=%2Fjobs%3Ftab%3Dactive";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        { message: "Email verified successfully. You can now sign in." },
        200
      )
    );

    render(<VerifyEmailForm />);

    const codeInput = screen.getByLabelText(/verification code/i);
    await userEvent.type(codeInput, "12ab3456");
    expect(codeInput).toHaveValue("123456");
    expect(codeInput).toHaveAttribute("inputmode", "numeric");
    expect(codeInput).toHaveAttribute("autocomplete", "one-time-code");
    expect(codeInput).toHaveAttribute("maxlength", "6");

    await userEvent.click(
      screen.getByRole("button", { name: /^verify email$/i })
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        "/login?verified=1&email=owner%40acme.example.com&next=%2Fjobs%3Ftab%3Dactive"
      )
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain("/auth/verify-email");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      email: "owner@acme.example.com",
      code: "123456",
    });
    expect(new Headers(init?.headers).has("Authorization")).toBe(false);
    expect(screen.getByText("Email verified")).toBeInTheDocument();
    expect(
      screen.getByText("Email verified successfully. You can now sign in.")
    ).toBeInTheDocument();
    expect(getStoredAccessToken()).toBeNull();
  });

  it("drops unsafe next values after successful verification", async () => {
    currentSearch =
      "email=owner%40acme.example.com&next=https%3A%2F%2Fevil.example%2Fphish";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        { message: "Email verified successfully. You can now sign in." },
        200
      )
    );

    render(<VerifyEmailForm />);

    await userEvent.type(
      screen.getByLabelText(/verification code/i),
      "123456"
    );
    await userEvent.click(
      screen.getByRole("button", { name: /^verify email$/i })
    );

    await waitFor(() =>
      expect(replaceMock).toHaveBeenCalledWith(
        "/login?verified=1&email=owner%40acme.example.com"
      )
    );
  });

  it("preserves a safe next path on the back-to-sign-in link", () => {
    currentSearch =
      "email=owner%40acme.example.com&next=%2Fjobs%3Ftab%3Dactive";

    const { unmount } = render(<VerifyEmailForm />);

    expect(
      screen.getByRole("link", { name: /back to sign in/i })
    ).toHaveAttribute("href", "/login?next=%2Fjobs%3Ftab%3Dactive");

    unmount();
    currentSearch =
      "email=owner%40acme.example.com&next=https%3A%2F%2Fevil.example%2Fphish";

    render(<VerifyEmailForm />);

    expect(
      screen.getByRole("link", { name: /back to sign in/i })
    ).toHaveAttribute("href", "/login");
  });

  it("displays an invalid or expired code error without redirecting", async () => {
    currentSearch = "email=owner%40acme.example.com";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Invalid or expired verification code." }, 400)
    );

    render(<VerifyEmailForm />);

    await userEvent.type(
      screen.getByLabelText(/verification code/i),
      "000000"
    );
    await userEvent.click(
      screen.getByRole("button", { name: /^verify email$/i })
    );

    await waitFor(() =>
      expect(
        screen.getByText("Invalid or expired verification code.")
      ).toBeInTheDocument()
    );
    expect(replaceMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /^verify email$/i })
    ).toBeEnabled();
  });

  it("shows a busy state while verifying", async () => {
    currentSearch = "email=owner%40acme.example.com";
    vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise<Response>(() => undefined)
    );

    render(<VerifyEmailForm />);

    await userEvent.type(
      screen.getByLabelText(/verification code/i),
      "123456"
    );
    await userEvent.click(
      screen.getByRole("button", { name: /^verify email$/i })
    );

    const busyButton = await screen.findByRole("button", {
      name: /verifying/i,
    });
    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute("aria-busy", "true");
    expect(screen.getByLabelText(/work email/i)).toBeDisabled();
    expect(screen.getByLabelText(/verification code/i)).toBeDisabled();
    expect(screen.getByRole("button", { name: /resend code/i })).toBeDisabled();
  });

  it("resends the verification code and starts the 60-second cooldown", async () => {
    currentSearch = "email=owner%40acme.example.com";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ message: RESEND_MESSAGE }, 202));

    render(<VerifyEmailForm />);

    const codeInput = screen.getByLabelText(/verification code/i);
    await userEvent.type(codeInput, "123456");
    await userEvent.click(
      screen.getByRole("button", { name: /^resend code$/i })
    );

    await waitFor(() =>
      expect(screen.getByText(RESEND_MESSAGE)).toBeInTheDocument()
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toContain("/auth/resend-verification");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      email: "owner@acme.example.com",
    });
    expect(screen.getByRole("button", { name: /resend code in 60s/i })).toBeDisabled();
    expect(codeInput).toHaveValue("");
  });

  it("counts down the resend cooldown and re-enables resend", async () => {
    vi.useFakeTimers();
    try {
      currentSearch = "email=owner%40acme.example.com";
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        jsonResponse({ message: RESEND_MESSAGE }, 202)
      );

      render(<VerifyEmailForm />);

      fireEvent.click(screen.getByRole("button", { name: /^resend code$/i }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(
        screen.getByRole("button", { name: /resend code in 60s/i })
      ).toBeDisabled();

      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(
        screen.getByRole("button", { name: /resend code in 59s/i })
      ).toBeDisabled();

      for (let step = 0; step < 59; step += 1) {
        act(() => {
          vi.advanceTimersByTime(1000);
        });
      }
      expect(
        screen.getByRole("button", { name: /^resend code$/i })
      ).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts the cooldown and shows the API error when resend is rate limited", async () => {
    currentSearch = "email=owner%40acme.example.com";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          detail:
            "Too many verification code requests. Please wait before trying again.",
        },
        429
      )
    );

    render(<VerifyEmailForm />);

    await userEvent.click(
      screen.getByRole("button", { name: /^resend code$/i })
    );

    await waitFor(() =>
      expect(
        screen.getByText(
          "Too many verification code requests. Please wait before trying again."
        )
      ).toBeInTheDocument()
    );
    expect(
      screen.getByRole("button", { name: /resend code in 60s/i })
    ).toBeDisabled();
  });

  it("shows a resend error without a cooldown for non-rate-limit failures", async () => {
    currentSearch = "email=owner%40acme.example.com";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse(
        {
          detail:
            "Unable to send verification email right now. Please try again later.",
        },
        503
      )
    );

    render(<VerifyEmailForm />);

    await userEvent.click(
      screen.getByRole("button", { name: /^resend code$/i })
    );

    await waitFor(() =>
      expect(
        screen.getByText(
          "Unable to send verification email right now. Please try again later."
        )
      ).toBeInTheDocument()
    );
    expect(
      screen.getByRole("button", { name: /^resend code$/i })
    ).toBeEnabled();
  });

  it("validates the email before requesting a resend", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<VerifyEmailForm />);

    await userEvent.click(
      screen.getByRole("button", { name: /^resend code$/i })
    );

    expect(screen.getByText("Email address is required.")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText(/work email/i), "bad");
    await userEvent.click(
      screen.getByRole("button", { name: /^resend code$/i })
    );

    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByLabelText(/work email/i)).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("resets the cooldown when the email address changes", async () => {
    currentSearch = "email=owner%40acme.example.com";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ message: RESEND_MESSAGE }, 202)
    );

    render(<VerifyEmailForm />);

    await userEvent.click(
      screen.getByRole("button", { name: /^resend code$/i })
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /resend code in 60s/i })
      ).toBeDisabled()
    );

    const emailInput = screen.getByLabelText(/work email/i);
    await userEvent.clear(emailInput);
    await userEvent.type(emailInput, "other@acme.example.com");

    expect(emailInput).toHaveValue("other@acme.example.com");
    expect(screen.getByRole("button", { name: /^resend code$/i })).toBeEnabled();
  });
});
