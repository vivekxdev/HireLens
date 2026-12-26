import * as React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ResumeDetailsPage from "@/app/(app)/resumes/[resumeId]/page";
import { ApiError } from "@/lib/api/errors";
import { candidatesApi, resumesApi } from "@/lib/api/services";
import { RESUME_POLL_INTERVAL_MS } from "@/lib/resumes/labels";
import type { ResumeDetail, ResumeExtractionRead } from "@/lib/types/api";
import {
  makeCandidateDetail,
  makeResumeDetail,
  makeResumeExtraction,
} from "@/test/resumes-fixtures";

vi.mock("next/navigation", () => ({
  useParams: () => ({ resumeId: "resume-1" }),
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    user: {
      id: "user-1",
      org_id: "org-1",
      email: "admin@example.com",
      first_name: "Admin",
      role: "admin",
      is_active: true,
      created_at: "2026-12-01T00:00:00Z",
    },
    status: "authenticated",
  }),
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

vi.mock("@/lib/api/services", () => ({
  resumesApi: {
    get: vi.fn(),
    getExtraction: vi.fn(),
    download: vi.fn(),
    remove: vi.fn(),
    retryExtraction: vi.fn(),
  },
  candidatesApi: {
    get: vi.fn(),
  },
}));

const getResumeMock = vi.mocked(resumesApi.get);
const getExtractionMock = vi.mocked(resumesApi.getExtraction);
const getCandidateMock = vi.mocked(candidatesApi.get);

function pendingResume(): ResumeDetail {
  return makeResumeDetail({
    processing_status: "pending",
    processed_at: null,
    extracted_text: null,
  });
}

function pendingExtraction(): ResumeExtractionRead {
  return makeResumeExtraction({
    extraction_status: "pending",
    structured_profile: null,
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("ResumeDetailsPage", () => {
  beforeEach(() => {
    getResumeMock.mockReset();
    getExtractionMock.mockReset();
    getCandidateMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows loading then renders resume, candidate, profile, extracted text, job, and metadata", async () => {
    const pending = deferred<ResumeDetail>();
    const detail = makeResumeDetail({
      extracted_text:
        "Ada Lovelace\nSenior Backend Engineer\nSkills: Python, PostgreSQL, FastAPI",
    });
    const extraction = makeResumeExtraction();
    const candidate = makeCandidateDetail({
      phone: "+1 555 0100",
      resume_count: 2,
      jobs: [
        {
          id: "job-1",
          title: "Senior Backend Engineer",
          department: "Engineering",
          status: "open",
          archived_at: null,
          resume_count: 1,
        },
      ],
    });
    getResumeMock.mockReturnValueOnce(pending.promise);
    getExtractionMock.mockResolvedValueOnce(extraction);
    getCandidateMock.mockResolvedValueOnce(candidate);
    render(<ResumeDetailsPage />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading resume details..."
    );

    await act(async () => {
      pending.resolve(detail);
    });

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "ada-lovelace-resume.pdf",
      })
    ).toBeInTheDocument();

    expect(getResumeMock).toHaveBeenCalledWith("resume-1", expect.any(AbortSignal));
    expect(getExtractionMock).toHaveBeenCalledWith(
      "resume-1",
      expect.any(AbortSignal)
    );
    expect(getCandidateMock).toHaveBeenCalledWith(
      "candidate-1",
      expect.any(AbortSignal)
    );
    expect(
      screen.getByText(
        /Uploaded Dec 20, 2026 for Senior Backend Engineer\./
      )
    ).toBeInTheDocument();

    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getAllByText("Extracted")).toHaveLength(2);
    expect(
      screen.getByText("No automatic status updates are currently needed.")
    ).toBeInTheDocument();

    expect(screen.getByText("Candidate profile")).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getAllByText("ada@example.com")).toHaveLength(2);
    expect(screen.getByText("+1 555 0100")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "View candidate profile" })
    ).toHaveAttribute("href", "/candidates/candidate-1");

    expect(screen.getByText("Professional summary")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Backend engineer focused on reliable APIs and data-intensive services."
      )
    ).toBeInTheDocument();
    expect(screen.getByText("Backend Engineering")).toBeInTheDocument();
    expect(screen.getByText("Skills")).toBeInTheDocument();
    expect(screen.getAllByText("Python").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("PostgreSQL").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Work experience")).toBeInTheDocument();
    expect(screen.getAllByText("Senior Backend Engineer").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText("Analytical Engines · full_time · 2021 – Present")
    ).toBeInTheDocument();
    expect(screen.getByText("Education")).toBeInTheDocument();
    expect(
      screen.getByText("Bachelor of Science · Computer Science")
    ).toBeInTheDocument();
    expect(screen.getByText("University of London · 2018")).toBeInTheDocument();
    expect(screen.getByText("Certifications")).toBeInTheDocument();
    expect(screen.getByText("AWS Certified Developer")).toBeInTheDocument();
    expect(screen.getByText("Projects")).toBeInTheDocument();
    expect(screen.getByText("Open Scheduler")).toBeInTheDocument();
    expect(screen.getByText("Achievements")).toBeInTheDocument();
    expect(
      screen.getAllByText("Reduced p95 latency by 30%")
    ).toHaveLength(2);
    expect(screen.getByText("Additional information")).toBeInTheDocument();
    expect(screen.getByText("Git")).toBeInTheDocument();
    expect(screen.getByText("Tools")).toBeInTheDocument();

    const extractedText = screen.getByText(
      /Skills: Python, PostgreSQL, FastAPI/
    );
    expect(extractedText.tagName).toBe("PRE");

    expect(screen.getByText("Associated job")).toBeInTheDocument();
    expect(screen.getByText("Engineering")).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
    expect(screen.getByText("1 resume")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View job" })).toHaveAttribute(
      "href",
      "/jobs/job-1"
    );
    expect(
      screen.getByRole("link", { name: "Back to resumes" })
    ).toHaveAttribute("href", "/resumes");

    expect(screen.getByText("Resume metadata")).toBeInTheDocument();
    expect(screen.getByText("277 KB")).toBeInTheDocument();
    expect(screen.getByText("application/pdf")).toBeInTheDocument();

    expect(screen.getByText("Extraction metadata")).toBeInTheDocument();
    expect(screen.getByText("gpt-4o-mini")).toBeInTheDocument();
    expect(screen.getByText("resume-extraction-v1")).toBeInTheDocument();
    expect(screen.getByText("1200")).toBeInTheDocument();
    expect(screen.getByText("800")).toBeInTheDocument();
    expect(screen.getByText("2000")).toBeInTheDocument();
    expect(screen.getByText("$0.001380")).toBeInTheDocument();
    expect(screen.getByText("2.5 s")).toBeInTheDocument();
    expect(getResumeMock).toHaveBeenCalledTimes(1);
  });

  it("keeps resume details visible when extraction and candidate loading fail", async () => {
    const detail = makeResumeDetail({
      extracted_text: "Fallback extracted resume text",
    });
    getResumeMock.mockResolvedValueOnce(detail);
    getExtractionMock.mockRejectedValueOnce(
      new Error("Extraction offline")
    );
    getCandidateMock.mockRejectedValueOnce(new Error("Candidate offline"));
    render(<ResumeDetailsPage />);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "ada-lovelace-resume.pdf",
      })
    ).toBeInTheDocument();

    expect(
      screen.getByText("Extraction details unavailable")
    ).toBeInTheDocument();
    expect(screen.getByText("Extraction offline")).toBeInTheDocument();
    expect(
      screen.getByText("Candidate details unavailable")
    ).toBeInTheDocument();
    expect(screen.getByText("Candidate offline")).toBeInTheDocument();

    expect(
      screen.getByText(
        "Candidate contact details are unavailable. Extracted profile data may still appear below."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Extraction details could not be loaded. Refresh to try again."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("Extraction metadata is unavailable.")
    ).toBeInTheDocument();
    expect(screen.getByText("Job details unavailable")).toBeInTheDocument();
    expect(
      screen.getByText("Fallback extracted resume text")
    ).toBeInTheDocument();
  });

  it("shows processing failure details and empty fallbacks for failed extraction", async () => {
    const detail = makeResumeDetail({
      processing_status: "failed",
      extraction_error: "The PDF appears to be corrupted.",
      extracted_text: null,
      processed_at: null,
    });
    const extraction = makeResumeExtraction({
      extraction_status: "failed",
      structured_profile: null,
      error_category: "extraction_failed",
      attempt_number: 2,
    });
    getResumeMock.mockResolvedValueOnce(detail);
    getExtractionMock.mockResolvedValueOnce(extraction);
    getCandidateMock.mockResolvedValueOnce(makeCandidateDetail());
    render(<ResumeDetailsPage />);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "ada-lovelace-resume.pdf",
      })
    ).toBeInTheDocument();

    expect(screen.getByText("PDF processing failed")).toBeInTheDocument();
    expect(
      screen.getByText("The PDF appears to be corrupted.")
    ).toBeInTheDocument();
    expect(screen.getAllByText("Failed").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText(
        "AI extraction failed; no structured profile is available."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "No extracted text is available because PDF processing failed."
      )
    ).toBeInTheDocument();
    expect(screen.getByText("Error category")).toBeInTheDocument();
    expect(screen.getByText("extraction_failed")).toBeInTheDocument();
    expect(
      screen.getByText("No automatic status updates are currently needed.")
    ).toBeInTheDocument();
  });

  it("renders a not-found state for missing resumes", async () => {
    getResumeMock.mockRejectedValueOnce(
      new ApiError("The requested resource was not found.", 404, {
        detail: "Resume not found",
      })
    );
    render(<ResumeDetailsPage />);

    expect(await screen.findByText("Resume not found")).toBeInTheDocument();
    expect(
      screen.getByText(
        "This resume may belong to an archived job or does not exist in your organization."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to resumes" })
    ).toHaveAttribute("href", "/resumes");
    expect(getExtractionMock).not.toHaveBeenCalled();
    expect(getCandidateMock).not.toHaveBeenCalled();
  });

  it("shows a load error and retries successfully", async () => {
    getResumeMock
      .mockRejectedValueOnce(new Error("Resume offline"))
      .mockResolvedValueOnce(makeResumeDetail());
    getExtractionMock.mockResolvedValueOnce(makeResumeExtraction());
    getCandidateMock.mockResolvedValueOnce(makeCandidateDetail());
    const user = userEvent.setup();
    render(<ResumeDetailsPage />);

    expect(
      await screen.findByText("Failed to load resume")
    ).toBeInTheDocument();
    expect(screen.getByText("Resume offline")).toBeInTheDocument();
    expect(getExtractionMock).not.toHaveBeenCalled();
    expect(getCandidateMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "ada-lovelace-resume.pdf",
      })
    ).toBeInTheDocument();
    expect(getResumeMock).toHaveBeenCalledTimes(2);
    expect(getExtractionMock).toHaveBeenCalledTimes(1);
    expect(getCandidateMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Failed to load resume")).not.toBeInTheDocument();
  });

  it("polls resume and extraction until terminal and stops without refetching candidate", async () => {
    vi.useFakeTimers();
    getResumeMock
      .mockResolvedValueOnce(pendingResume())
      .mockResolvedValueOnce(makeResumeDetail());
    getExtractionMock
      .mockResolvedValueOnce(pendingExtraction())
      .mockResolvedValueOnce(makeResumeExtraction());
    getCandidateMock.mockResolvedValueOnce(makeCandidateDetail());
    render(<ResumeDetailsPage />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "ada-lovelace-resume.pdf",
      })
    ).toBeInTheDocument();
    expect(screen.getAllByText("Pending").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText(
        "Resume and extraction statuses refresh automatically until processing finishes."
      )
    ).toBeInTheDocument();
    expect(getResumeMock).toHaveBeenCalledTimes(1);
    expect(getExtractionMock).toHaveBeenCalledTimes(1);
    expect(getCandidateMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS);
    });

    expect(getResumeMock).toHaveBeenCalledTimes(2);
    expect(getExtractionMock).toHaveBeenCalledTimes(2);
    expect(getCandidateMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getAllByText("Extracted")).toHaveLength(2);
    expect(
      screen.getByText("Professional summary")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "No automatic status updates are currently needed."
      )
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS * 3);
    });
    expect(getResumeMock).toHaveBeenCalledTimes(2);
    expect(getExtractionMock).toHaveBeenCalledTimes(2);
    expect(getCandidateMock).toHaveBeenCalledTimes(1);
  });

  it("pauses polling on failure and retries resume and extraction manually", async () => {
    vi.useFakeTimers();
    getResumeMock
      .mockResolvedValueOnce(pendingResume())
      .mockRejectedValueOnce(new Error("Poll offline"))
      .mockResolvedValueOnce(makeResumeDetail());
    getExtractionMock
      .mockResolvedValueOnce(pendingExtraction())
      .mockResolvedValueOnce(pendingExtraction())
      .mockResolvedValueOnce(makeResumeExtraction());
    getCandidateMock.mockResolvedValue(makeCandidateDetail());
    render(<ResumeDetailsPage />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "ada-lovelace-resume.pdf",
      })
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS);
    });

    expect(getResumeMock).toHaveBeenCalledTimes(2);
    expect(getExtractionMock).toHaveBeenCalledTimes(2);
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
    expect(getResumeMock).toHaveBeenCalledTimes(2);
    expect(getExtractionMock).toHaveBeenCalledTimes(2);

    fireEvent.click(
      screen.getByRole("button", { name: "Retry status check" })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(getResumeMock).toHaveBeenCalledTimes(3);
    expect(getExtractionMock).toHaveBeenCalledTimes(3);
    expect(getCandidateMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getAllByText("Extracted")).toHaveLength(2);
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
    expect(getResumeMock).toHaveBeenCalledTimes(3);
  });

  it("refreshes manually and preserves the loaded view while refreshing", async () => {
    const refreshPending = deferred<ResumeDetail>();
    getResumeMock
      .mockResolvedValueOnce(makeResumeDetail())
      .mockReturnValueOnce(refreshPending.promise);
    getExtractionMock.mockResolvedValue(makeResumeExtraction());
    getCandidateMock.mockResolvedValue(makeCandidateDetail());
    const user = userEvent.setup();
    render(<ResumeDetailsPage />);

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "ada-lovelace-resume.pdf",
      })
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getResumeMock).toHaveBeenCalledTimes(2));
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "ada-lovelace-resume.pdf",
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Loading resume details...")
    ).not.toBeInTheDocument();

    await act(async () => {
      refreshPending.resolve(
        makeResumeDetail({ original_filename: "ada-lovelace-resume-v2.pdf" })
      );
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "ada-lovelace-resume-v2.pdf",
      })
    ).toBeInTheDocument();
    expect(getExtractionMock).toHaveBeenCalledTimes(2);
    expect(getCandidateMock).toHaveBeenCalledTimes(2);
  });
});
