import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AuditLogsPage from "@/app/(app)/audit-logs/page";
import CandidatesPage from "@/app/(app)/candidates/page";
import ResumeDetailsPage from "@/app/(app)/resumes/[resumeId]/page";
import TeamSettingsPage from "@/app/(app)/settings/team/page";
import { RegisterForm } from "@/components/auth/register-form";
import { ToastProvider } from "@/components/ui/toast";
import { ApiError } from "@/lib/api/errors";
import {
  auditLogsApi,
  candidatesApi,
  jobsApi,
  resumesApi,
  usersApi,
} from "@/lib/api/services";
import type { UserRead } from "@/lib/types/api";
import { makeJobList } from "@/test/jobs-fixtures";
import {
  makeCandidateDetail,
  makeCandidateList,
  makeCandidateSummary,
  makeResumeDetail,
  makeResumeExtraction,
} from "@/test/resumes-fixtures";

const mockReplace = vi.fn();
let currentSearchParams = new URLSearchParams();
let currentUser: UserRead = {
  id: "admin-1",
  org_id: "org-1",
  email: "admin@acme.example.com",
  first_name: "Admin",
  role: "admin",
  is_active: true,
  created_at: "2026-12-01T00:00:00Z",
};
const registerMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => currentSearchParams,
  useParams: () => ({ resumeId: "resume-1" }),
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

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    user: currentUser,
    status: "unauthenticated",
    register: registerMock,
  }),
}));

vi.mock("@/lib/api/services", () => ({
  usersApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    listInvitations: vi.fn(),
    createInvitation: vi.fn(),
    revokeInvitation: vi.fn(),
    acceptInvitation: vi.fn(),
    rejectInvitation: vi.fn(),
  },
  candidatesApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    archive: vi.fn(),
  },
  jobsApi: {
    list: vi.fn(),
  },
  resumesApi: {
    get: vi.fn(),
    getExtraction: vi.fn(),
    download: vi.fn(),
    remove: vi.fn(),
    retryExtraction: vi.fn(),
  },
  auditLogsApi: {
    list: vi.fn(),
  },
}));

const VALID_INVITE_TOKEN = "a".repeat(32);

describe("Phase D.1 Integration Workflows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentSearchParams = new URLSearchParams();
    currentUser = {
      id: "admin-1",
      org_id: "org-1",
      email: "admin@acme.example.com",
      first_name: "Admin",
      role: "admin",
      is_active: true,
      created_at: "2026-12-01T00:00:00Z",
    };
  });

  describe("Invitation acceptance UI (/register?invite=<token>)", () => {
    it("accepts a valid invitation without calling organization registration", async () => {
      const user = userEvent.setup();
      currentSearchParams = new URLSearchParams(`invite=${VALID_INVITE_TOKEN}`);
      vi.mocked(usersApi.acceptInvitation).mockResolvedValue({
        id: "user-new",
        org_id: "org-1",
        email: "neha@acme.example.com",
        first_name: "Neha",
        role: "recruiter",
        is_active: true,
        created_at: "2026-12-26T00:00:00Z",
      });

      render(<RegisterForm />);
      expect(
        screen.getByRole("heading", { name: /Accept team invitation/i })
      ).toBeInTheDocument();

      await user.type(screen.getByLabelText(/First name/i), "Neha");
      await user.type(screen.getByLabelText(/^Create password/i), "StrongPass!123");
      await user.type(screen.getByLabelText(/Confirm password/i), "StrongPass!123");
      await user.click(screen.getByRole("button", { name: /Accept invitation/i }));

      await waitFor(() => {
        expect(usersApi.acceptInvitation).toHaveBeenCalledWith({
          token: VALID_INVITE_TOKEN,
          first_name: "Neha",
          password: "StrongPass!123",
        });
      });
      expect(registerMock).not.toHaveBeenCalled();
      expect(screen.getByText(/neha@acme.example.com/i)).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: /Sign in to workspace/i })
      ).toHaveAttribute("href", "/login?email=neha%40acme.example.com");
    });

    it("handles expired/invalid invitation errors without exposing the raw token", async () => {
      const user = userEvent.setup();
      currentSearchParams = new URLSearchParams(`invite=${VALID_INVITE_TOKEN}`);
      vi.mocked(usersApi.acceptInvitation).mockRejectedValue(
        new ApiError(`Bad token ${VALID_INVITE_TOKEN}`, 400)
      );

      render(<RegisterForm />);
      await user.type(screen.getByLabelText(/^Create password/i), "StrongPass!123");
      await user.type(screen.getByLabelText(/Confirm password/i), "StrongPass!123");
      await user.click(screen.getByRole("button", { name: /Accept invitation/i }));

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(/invalid, expired, revoked/i);
      expect(alert.textContent).not.toContain(VALID_INVITE_TOKEN);
    });

    it("declines an invitation after confirmation", async () => {
      const user = userEvent.setup();
      currentSearchParams = new URLSearchParams(`invite=${VALID_INVITE_TOKEN}`);
      vi.mocked(usersApi.rejectInvitation).mockResolvedValue({
        message: "Invitation declined.",
      });

      render(<RegisterForm />);
      await user.click(screen.getByRole("button", { name: /Decline invitation/i }));
      const dialog = screen.getByRole("dialog");
      await user.click(
        within(dialog).getByRole("button", { name: /Decline invitation/i })
      );

      await waitFor(() => {
        expect(usersApi.rejectInvitation).toHaveBeenCalledWith({
          token: VALID_INVITE_TOKEN,
        });
      });
      expect(
        screen.getByRole("heading", { name: /Invitation declined/i })
      ).toBeInTheDocument();
    });
  });

  describe("Candidate management UI (/candidates)", () => {
    it("creates a candidate, handles duplicate 409, edits, and archives (admin-only)", async () => {
      const user = userEvent.setup();
      const summary = makeCandidateSummary({
        id: "cand-1",
        full_name: "Meera Nair",
        email: "meera@example.com",
      });
      vi.mocked(jobsApi.list).mockResolvedValue(makeJobList([]));
      vi.mocked(candidatesApi.list).mockResolvedValue(makeCandidateList([summary]));
      vi.mocked(candidatesApi.get).mockResolvedValue(
        makeCandidateDetail({
          id: "cand-1",
          full_name: "Meera Nair",
          email: "meera@example.com",
          phone: "+1-555-0100",
        })
      );
      vi.mocked(candidatesApi.create)
        .mockRejectedValueOnce(new ApiError("Conflict", 409))
        .mockResolvedValueOnce(
          makeCandidateDetail({ id: "cand-2", full_name: "Riya Rao" })
        );
      vi.mocked(candidatesApi.update).mockResolvedValue(
        makeCandidateDetail({
          id: "cand-1",
          full_name: "Meera Krishnan",
          email: "meera@example.com",
          phone: "+1-555-0100",
        })
      );
      vi.mocked(candidatesApi.archive).mockResolvedValue(undefined);

      render(
        <ToastProvider>
          <CandidatesPage />
        </ToastProvider>
      );

      expect(await screen.findByText("Meera Nair")).toBeInTheDocument();

      // Create -> 409 conflict -> retry success
      await user.click(screen.getByRole("button", { name: /Add candidate/i }));
      await user.type(screen.getByLabelText(/Full name/i), "Riya Rao");
      await user.type(screen.getByLabelText(/Email address/i), "riya@example.com");
      await user.click(
        screen.getAllByRole("button", { name: /Add candidate/i })[1]
      );
      expect(
        await screen.findByText(/already exists in your organization/i)
      ).toBeInTheDocument();

      await user.click(
        screen.getAllByRole("button", { name: /Add candidate/i })[1]
      );
      await waitFor(() => {
        expect(candidatesApi.create).toHaveBeenCalledTimes(2);
      });

      // Edit loads phone via candidatesApi.get
      await user.click(screen.getByRole("button", { name: /Edit Meera Nair/i }));
      expect(await screen.findByDisplayValue("+1-555-0100")).toBeInTheDocument();
      const nameInput = screen.getByLabelText(/Full name/i);
      await user.clear(nameInput);
      await user.type(nameInput, "Meera Krishnan");
      await user.click(screen.getByRole("button", { name: /Save changes/i }));
      await waitFor(() => {
        expect(candidatesApi.update).toHaveBeenCalledWith("cand-1", {
          full_name: "Meera Krishnan",
          email: "meera@example.com",
          phone: "+1-555-0100",
        });
      });

      // Archive with ConfirmDialog
      await user.click(
        screen.getByRole("button", { name: /Archive Meera Nair/i })
      );
      await user.click(
        screen.getByRole("button", { name: /Archive candidate/i })
      );
      await waitFor(() => {
        expect(candidatesApi.archive).toHaveBeenCalledWith("cand-1");
      });
    });

    it("hides archive button for recruiters", async () => {
      currentUser = { ...currentUser, role: "recruiter" };
      vi.mocked(jobsApi.list).mockResolvedValue(makeJobList([]));
      vi.mocked(candidatesApi.list).mockResolvedValue(
        makeCandidateList([
          makeCandidateSummary({ id: "cand-1", full_name: "Meera Nair" }),
        ])
      );

      render(
        <ToastProvider>
          <CandidatesPage />
        </ToastProvider>
      );

      expect(await screen.findByText("Meera Nair")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Archive Meera Nair/i })
      ).not.toBeInTheDocument();
    });
  });

  describe("Resume management UI (/resumes/[resumeId])", () => {
    it("supports retry extraction (503 + 202), authenticated download, and admin delete", async () => {
      const user = userEvent.setup();
      vi.mocked(resumesApi.get).mockResolvedValue(
        makeResumeDetail({
          id: "resume-1",
          original_filename: "alice.pdf",
          processing_status: "completed",
        })
      );
      vi.mocked(resumesApi.getExtraction).mockResolvedValue(
        makeResumeExtraction({
          extraction_status: "failed",
          structured_profile: null,
          error_category: "provider_error",
        })
      );
      vi.mocked(candidatesApi.get).mockResolvedValue(makeCandidateDetail({}));
      vi.mocked(resumesApi.retryExtraction)
        .mockRejectedValueOnce(new ApiError("AI extraction provider is not configured.", 503))
        .mockResolvedValueOnce({ status: "queued" });
      vi.mocked(resumesApi.download).mockResolvedValue(
        new Blob(["%PDF-1.4"], { type: "application/pdf" })
      );
      vi.mocked(resumesApi.remove).mockResolvedValue(undefined);

      const originalCreateObjectURL = URL.createObjectURL;
      const originalRevokeObjectURL = URL.revokeObjectURL;
      const createUrlMock = vi.fn().mockReturnValue("blob:http://localhost/fake-pdf");
      const revokeUrlMock = vi.fn();
      Object.defineProperty(URL, "createObjectURL", {
        configurable: true,
        writable: true,
        value: createUrlMock,
      });
      Object.defineProperty(URL, "revokeObjectURL", {
        configurable: true,
        writable: true,
        value: revokeUrlMock,
      });

      try {
        render(<ResumeDetailsPage />);
        expect(await screen.findByRole("button", { name: /Download PDF/i })).toBeInTheDocument();

        // Download triggers blob URL creation
        await user.click(screen.getByRole("button", { name: /Download PDF/i }));
        await waitFor(() => {
          expect(resumesApi.download).toHaveBeenCalledWith("resume-1", undefined);
          expect(createUrlMock).toHaveBeenCalled();
        });

        // Retry extraction -> 503 error -> 202 queued
        await user.click(screen.getByRole("button", { name: /Retry extraction/i }));
        expect(
          await screen.findByText(/not configured/i)
        ).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: /Retry extraction/i }));
        expect(
          await screen.findByText(/AI extraction has been queued/i)
        ).toBeInTheDocument();

        // Admin delete redirects to /resumes
        await user.click(screen.getByRole("button", { name: /^Delete$/i }));
        await user.click(screen.getByRole("button", { name: /Delete resume/i }));
        await waitFor(() => {
          expect(resumesApi.remove).toHaveBeenCalledWith("resume-1");
          expect(mockReplace).toHaveBeenCalledWith("/resumes");
        });
        await waitFor(
          () => {
            expect(revokeUrlMock).toHaveBeenCalledWith(
              "blob:http://localhost/fake-pdf"
            );
          },
          { timeout: 2000 }
        );
      } finally {
        Object.defineProperty(URL, "createObjectURL", {
          configurable: true,
          writable: true,
          value: originalCreateObjectURL,
        });
        Object.defineProperty(URL, "revokeObjectURL", {
          configurable: true,
          writable: true,
          value: originalRevokeObjectURL,
        });
      }
    });
  });

  describe("Audit logs viewer (/audit-logs)", () => {
    it("renders paginated events, applies filters, validates UUID, and scrubs sensitive metadata", async () => {
      const user = userEvent.setup();
      vi.mocked(auditLogsApi.list).mockResolvedValue({
        items: [
          {
            id: "log-1",
            org_id: "org-1",
            actor_user_id: "admin-1",
            action: "team.role_updated",
            entity_type: "user",
            entity_id: "11111111-1111-4111-8111-111111111111",
            metadata_json: {
              new_role: "admin",
              password: "should-never-appear",
              raw_token: "secret-token",
            },
            created_at: "2026-12-26T08:00:00Z",
          },
        ],
        total: 1,
        page: 1,
        page_size: 20,
        total_pages: 1,
        has_next: false,
        has_previous: false,
      });

      render(<AuditLogsPage />);
      expect(await screen.findByText("team.role_updated")).toBeInTheDocument();
      expect(screen.getByText(/new_role: admin/i)).toBeInTheDocument();
      expect(screen.queryByText(/should-never-appear/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/secret-token/i)).not.toBeInTheDocument();

      // Invalid entity UUID shows warning
      await user.type(screen.getByLabelText(/Entity ID/i), "not-a-uuid");
      await user.click(screen.getByRole("button", { name: /Apply filters/i }));
      expect(
        await screen.findByText(/must be a valid UUID/i)
      ).toBeInTheDocument();

      // Valid filter applies cleanly
      await user.clear(screen.getByLabelText(/Entity ID/i));
      await user.type(screen.getByLabelText(/^Action$/i), "job.created");
      await user.click(screen.getByRole("button", { name: /Apply filters/i }));
      await waitFor(() => {
        expect(auditLogsApi.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ action: "job.created", page: 1 }),
          expect.any(AbortSignal)
        );
      });
    });

    it("blocks recruiters from viewing audit logs without calling the API", () => {
      currentUser = { ...currentUser, role: "recruiter" };
      render(<AuditLogsPage />);
      expect(screen.getByText(/Admin access required/i)).toBeInTheDocument();
      expect(auditLogsApi.list).not.toHaveBeenCalled();
    });
  });

  describe("Team Management (/settings/team)", () => {
    it("blocks recruiters and lets admins view members & revoke invitations", async () => {
      const user = userEvent.setup();
      currentUser = { ...currentUser, role: "recruiter" };
      const { unmount } = render(<TeamSettingsPage />);
      expect(screen.getByText(/Admin access required/i)).toBeInTheDocument();
      expect(usersApi.list).not.toHaveBeenCalled();
      unmount();

      currentUser = { ...currentUser, role: "admin" };
      vi.mocked(usersApi.list).mockResolvedValue({
        items: [currentUser],
        total: 1,
        page: 1,
        page_size: 100,
        total_pages: 1,
        has_next: false,
        has_previous: false,
      });
      vi.mocked(usersApi.listInvitations).mockResolvedValue({
        items: [
          {
            id: "inv-1",
            org_id: "org-1",
            email: "pending@acme.example.com",
            first_name: "Priya",
            role: "recruiter",
            invited_by_user_id: "admin-1",
            expires_at: "2027-01-05T00:00:00Z",
            accepted_at: null,
            rejected_at: null,
            revoked_at: null,
            created_at: "2026-12-26T00:00:00Z",
          },
        ],
        total: 1,
        page: 1,
        page_size: 50,
        total_pages: 1,
        has_next: false,
        has_previous: false,
      });
      vi.mocked(usersApi.revokeInvitation).mockResolvedValue(undefined);

      render(<TeamSettingsPage />);
      expect(await screen.findByText("pending@acme.example.com")).toBeInTheDocument();
      expect(screen.getByText("You")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: /^Revoke$/i }));
      await user.click(
        screen.getByRole("button", { name: /Revoke invitation/i })
      );
      await waitFor(() => {
        expect(usersApi.revokeInvitation).toHaveBeenCalledWith("inv-1");
      });
    });
  });
});
