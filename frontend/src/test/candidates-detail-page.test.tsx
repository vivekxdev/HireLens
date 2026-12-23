import * as React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import CandidateDetailsPage from "@/app/(app)/candidates/[candidateId]/page";
import { ToastProvider } from "@/components/ui/toast";
import { ApiError } from "@/lib/api/errors";
import { candidatesApi, workflowApi } from "@/lib/api/services";
import { RESUME_POLL_INTERVAL_MS } from "@/lib/resumes/labels";
import type {
  CandidateDetail,
  CandidateJobRead,
  CandidateResumeRead,
} from "@/lib/types/api";
import { makeCandidateDetail } from "@/test/resumes-fixtures";

vi.mock("next/navigation", () => ({
  useParams: () => ({ candidateId: "candidate-2" }),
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
    user: {
      id: "user-1",
      org_id: "org-1",
      email: "recruiter@acme.example.com",
      role: "recruiter",
      created_at: "2026-12-01T00:00:00Z",
    },
  }),
}));

vi.mock("@/lib/api/services", () => ({
  candidatesApi: {
    get: vi.fn(),
  },
  workflowApi: {
    getHistory: vi.fn(),
    addToShortlist: vi.fn(),
    removeFromShortlist: vi.fn(),
    listShortlist: vi.fn(),
    updateStatus: vi.fn(),
    recordDecision: vi.fn(),
  },
}));

const getCandidateMock = vi.mocked(candidatesApi.get);
const getHistoryMock = vi.mocked(workflowApi.getHistory);
const addToShortlistMock = vi.mocked(workflowApi.addToShortlist);

function renderPage() {
  return render(
    <ToastProvider>
      <CandidateDetailsPage />
    </ToastProvider>
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeTwoResumeDetail(): CandidateDetail {
  const base = makeCandidateDetail();
  const firstResume = base.resumes[0];
  const secondResume: CandidateResumeRead = {
    ...firstResume,
    id: "resume-2",
    job_id: "job-2",
    job_title: "Data Engineer",
    original_filename: "ada-lovelace-data-resume.pdf",
    file_size: 1048576,
    page_count: 12,
  };
  const jobs: CandidateJobRead[] = [
    ...base.jobs,
    {
      id: "job-2",
      title: "Data Engineer",
      department: null,
      status: "closed",
      archived_at: "2026-12-19T09:30:00Z",
      resume_count: 1,
    },
  ];
  return makeCandidateDetail({
    resume_count: 2,
    resumes: [firstResume, secondResume],
    jobs,
  });
}

function makeMinimalDetail(
  overrides: Partial<CandidateDetail> = {}
): CandidateDetail {
  return makeCandidateDetail({
    resume_count: 0,
    extraction_status: "completed",
    skills: [],
    extracted_profile: null,
    jobs: [],
    resumes: [],
    ...overrides,
  });
}

function makeStatusDetail(pending: boolean): CandidateDetail {
  const base = makeTwoResumeDetail();
  const resumes = pending
    ? [
        base.resumes[0],
        {
          ...base.resumes[1],
          processing_status: "pending" as const,
          processed_at: null,
          processing_started_at: null,
          extraction: {
            ...base.resumes[1].extraction,
            extraction_status: "not_started" as const,
            structured_profile: null,
            attempt_number: null,
            error_category: null,
            created_at: null,
            updated_at: null,
          },
        },
      ]
    : base.resumes;
  return makeMinimalDetail({
    resume_count: 2,
    resumes,
  });
}

describe("CandidateDetailsPage", () => {
  beforeEach(() => {
    getCandidateMock.mockReset();
    getHistoryMock.mockReset();
    addToShortlistMock.mockReset();
    getHistoryMock.mockResolvedValue({
      job_id: "job-1",
      candidate_id: "candidate-2",
      items: [],
      total: 0,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows loading then renders candidate profile, jobs, resumes, metadata, and links", async () => {
    const pending = deferred<CandidateDetail>();
    const detail = makeTwoResumeDetail();
    getCandidateMock.mockReturnValueOnce(pending.promise);
    renderPage();

    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading candidate profile..."
    );

    await act(async () => {
      pending.resolve(detail);
    });

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Ada Lovelace",
      })
    ).toBeInTheDocument();
    expect(getCandidateMock).toHaveBeenCalledWith(
      "candidate-2",
      expect.any(AbortSignal)
    );

    expect(
      screen.getByText("Candidate since Dec 20, 2026 · 2 resumes on file.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "ada@example.com" })
    ).toHaveAttribute("href", "mailto:ada@example.com");
    expect(screen.getByText("+1 555 0100")).toBeInTheDocument();
    expect(screen.getAllByText("Python").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Extracted").length).toBeGreaterThanOrEqual(2);

    expect(
      screen.getByRole("heading", { name: "Extracted candidate profile" })
    ).toBeInTheDocument();
    expect(screen.getByText("Professional summary")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Backend engineer focused on reliable APIs and data-intensive services."
      )
    ).toBeInTheDocument();
    expect(screen.getByText("Work experience")).toBeInTheDocument();
    expect(screen.getByText("Education")).toBeInTheDocument();
    expect(screen.getByText("Certifications")).toBeInTheDocument();
    expect(screen.getByText("Projects")).toBeInTheDocument();

    expect(
      screen.getByRole("heading", { name: "Resumes" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "ada-lovelace-resume.pdf" })
    ).toHaveAttribute("href", "/resumes/resume-1");
    expect(
      screen.getByRole("link", {
        name: "ada-lovelace-data-resume.pdf",
      })
    ).toHaveAttribute("href", "/resumes/resume-2");
    expect(screen.getByText(/277 KB · 2 pages/)).toBeInTheDocument();
    expect(screen.getByText(/1\.0 MB · 12 pages/)).toBeInTheDocument();

    expect(
      screen.getByRole("heading", { name: "Associated jobs" })
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("link", { name: "Senior Backend Engineer" })
        .every((link) => link.getAttribute("href") === "/jobs/job-1")
    ).toBe(true);
    expect(
      screen
        .getAllByRole("link", { name: "Data Engineer" })
        .every((link) => link.getAttribute("href") === "/jobs/job-2")
    ).toBe(true);
    expect(
      screen.getByRole("link", { name: "View matches" })
    ).toHaveAttribute("href", "/jobs/job-1/matches");
    expect(
      screen.getByRole("link", { name: "Shortlist" })
    ).toHaveAttribute("href", "/jobs/job-1/matches?tab=shortlist");
    expect(screen.getByText("Engineering")).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
    expect(screen.queryByText("Closed")).not.toBeInTheDocument();

    expect(
      screen.getByRole("heading", { name: "Candidate metadata" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "No automatic status updates are currently needed."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to candidates" })
    ).toHaveAttribute("href", "/candidates");
    expect(getCandidateMock).toHaveBeenCalledTimes(1);
  });

  it("renders fallbacks for missing identity, contact, skills, profile, jobs, and resumes", async () => {
    const detail = makeMinimalDetail({
      full_name: null,
      email: null,
      phone: null,
    });
    getCandidateMock.mockResolvedValueOnce(detail);
    renderPage();

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Unnamed candidate",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Candidate since Dec 20, 2026 · 0 resumes on file.")
    ).toBeInTheDocument();
    expect(screen.getByText("Email not available")).toBeInTheDocument();
    expect(screen.getByText("Phone not available")).toBeInTheDocument();
    expect(screen.getByText("No skills extracted yet.")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Extraction completed but no validated structured profile is available."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("No resumes are linked to this candidate yet.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("No jobs are linked to this candidate yet.")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "No automatic status updates are currently needed."
      )
    ).toBeInTheDocument();
  });

  it("shows failed extraction messaging and resume extraction error details", async () => {
    const base = makeCandidateDetail();
    const detail = makeMinimalDetail({
      resume_count: 1,
      extraction_status: "failed",
      resumes: [
        {
          ...base.resumes[0],
          extraction: {
            ...base.resumes[0].extraction,
            extraction_status: "failed",
            structured_profile: null,
            attempt_number: 2,
            error_category: "extraction_failed",
          },
        },
      ],
    });
    getCandidateMock.mockResolvedValueOnce(detail);
    renderPage();

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Ada Lovelace",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "AI extraction failed; no structured profile is available."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("Extraction error: extraction_failed")
    ).toBeInTheDocument();
    expect(screen.getAllByText("Failed").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText(
        "No automatic status updates are currently needed."
      )
    ).toBeInTheDocument();
  });

  it("renders a not-found state for missing candidates", async () => {
    getCandidateMock.mockRejectedValueOnce(
      new ApiError("The requested resource was not found.", 404, {
        detail: "Candidate not found",
      })
    );
    renderPage();

    expect(
      await screen.findByText("Candidate not found")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "This candidate may not exist in your organization."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to candidates" })
    ).toHaveAttribute("href", "/candidates");
    expect(getCandidateMock).toHaveBeenCalledTimes(1);
  });

  it("shows a load error and retries successfully", async () => {
    getCandidateMock
      .mockRejectedValueOnce(new Error("Candidate offline"))
      .mockResolvedValueOnce(makeMinimalDetail());
    renderPage();

    expect(
      await screen.findByText("Failed to load candidate profile")
    ).toBeInTheDocument();
    expect(screen.getByText("Candidate offline")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Ada Lovelace",
      })
    ).toBeInTheDocument();
    expect(getCandidateMock).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByText("Failed to load candidate profile")
    ).not.toBeInTheDocument();
  });

  it("polls while any resume is active and stops when processing completes", async () => {
    vi.useFakeTimers();
    const waiting = makeStatusDetail(true);
    const terminal = makeStatusDetail(false);
    getCandidateMock
      .mockResolvedValueOnce(waiting)
      .mockResolvedValueOnce(terminal);
    renderPage();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Ada Lovelace",
      })
    ).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText("Not started")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Candidate and resume statuses refresh automatically until processing finishes."
      )
    ).toBeInTheDocument();
    expect(getCandidateMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS);
    });

    expect(getCandidateMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Pending")).not.toBeInTheDocument();
    expect(screen.getAllByText("Completed").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText(
        "No automatic status updates are currently needed."
      )
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS * 3);
    });
    expect(getCandidateMock).toHaveBeenCalledTimes(2);
  });

  it("pauses polling on failure and resumes through manual retry", async () => {
    vi.useFakeTimers();
    const waiting = makeStatusDetail(true);
    const terminal = makeStatusDetail(false);
    getCandidateMock
      .mockResolvedValueOnce(waiting)
      .mockRejectedValueOnce(new Error("Poll offline"))
      .mockResolvedValueOnce(terminal);
    renderPage();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Ada Lovelace",
      })
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS);
    });

    expect(getCandidateMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Status refresh failed")).toBeInTheDocument();
    expect(screen.getByText("Poll offline")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Automatic status updates are paused. Use Retry status check to try again."
      )
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS * 3);
    });
    expect(getCandidateMock).toHaveBeenCalledTimes(2);

    fireEvent.click(
      screen.getByRole("button", { name: "Retry status check" })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(getCandidateMock).toHaveBeenCalledTimes(3);
    expect(screen.queryByText("Pending")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Status refresh failed")
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "No automatic status updates are currently needed."
      )
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS * 3);
    });
    expect(getCandidateMock).toHaveBeenCalledTimes(3);
  });

  it("refreshes manually and preserves the loaded view while refreshing", async () => {
    const refreshPending = deferred<CandidateDetail>();
    getCandidateMock
      .mockResolvedValueOnce(makeMinimalDetail())
      .mockReturnValueOnce(refreshPending.promise);
    renderPage();

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Ada Lovelace",
      })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getCandidateMock).toHaveBeenCalledTimes(2));
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Ada Lovelace",
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Loading candidate profile...")
    ).not.toBeInTheDocument();

    await act(async () => {
      refreshPending.resolve(
        makeMinimalDetail({
          full_name: "Ada Byron",
          email: "byron@example.com",
        })
      );
    });

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Ada Byron",
      })
    ).toBeInTheDocument();
    expect(screen.getByText("byron@example.com")).toBeInTheDocument();
    expect(getCandidateMock).toHaveBeenCalledTimes(2);
  });

  it("refreshes candidate detail after a recruiter workflow mutation", async () => {
    const detail = makeCandidateDetail();
    getCandidateMock.mockResolvedValue(detail);
    getHistoryMock
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: detail.id,
        items: [],
        total: 0,
      })
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: detail.id,
        items: [
          {
            id: "hist-1",
            org_id: "org-1",
            job_id: "job-1",
            candidate_id: detail.id,
            previous_status: "new",
            new_status: "shortlisted",
            action: "shortlist_added",
            reason: null,
            recruiter_user_id: "user-1",
            created_at: "2026-12-20T10:05:00Z",
          },
        ],
        total: 1,
      });
    addToShortlistMock.mockResolvedValueOnce({
      id: "app-1",
      org_id: "org-1",
      job_id: "job-1",
      candidate_id: detail.id,
      status: "shortlisted",
      created_at: "2026-12-20T10:00:00Z",
      updated_at: "2026-12-20T10:05:00Z",
    });

    const user = userEvent.setup();
    renderPage();

    const shortlistBtn = await screen.findByRole("button", {
      name: "Shortlist candidate",
    });
    await user.click(shortlistBtn);

    await waitFor(() =>
      expect(addToShortlistMock).toHaveBeenCalledWith("job-1", detail.id)
    );
    await waitFor(() => expect(getCandidateMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Added to shortlist")).toBeInTheDocument();
  });
});
