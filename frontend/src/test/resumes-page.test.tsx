import * as React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ResumesPage from "@/app/(app)/resumes/page";
import { ToastProvider } from "@/components/ui/toast";
import { candidatesApi, jobsApi } from "@/lib/api/services";
import { RESUME_POLL_INTERVAL_MS } from "@/lib/resumes/labels";
import type {
  CandidateListParams,
  CandidateListResponse,
  ExtractionStatus,
  ProcessingStatus,
  JobListResponse,
} from "@/lib/types/api";
import { makeJob, makeJobList } from "@/test/jobs-fixtures";
import {
  makeCandidateList,
  makeCandidateSummary,
} from "@/test/resumes-fixtures";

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
  candidatesApi: {
    list: vi.fn(),
  },
  jobsApi: {
    list: vi.fn(),
  },
  resumesApi: {
    upload: vi.fn(),
    getUploadBatch: vi.fn(),
  },
}));

const candidatesListMock = vi.mocked(candidatesApi.list);
const jobsListMock = vi.mocked(jobsApi.list);

function jobsResponse(): JobListResponse {
  return makeJobList([
    makeJob({ id: "job-1", title: "Senior Backend Engineer" }),
    makeJob({ id: "job-2", title: "Data Engineer" }),
  ]);
}

function activeCandidate(
  processingStatus: ProcessingStatus = "processing",
  extractionStatus: ExtractionStatus = "processing"
) {
  const base = makeCandidateSummary();
  return makeCandidateSummary({
    latest_resume: {
      ...base.latest_resume!,
      processing_status: processingStatus,
      processed_at: null,
    },
    extraction_status: extractionStatus,
  });
}

function renderPage() {
  return render(
    <ToastProvider>
      <ResumesPage />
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

function lastCandidateParams(): CandidateListParams | undefined {
  const calls = candidatesListMock.mock.calls;
  return calls[calls.length - 1]?.[0];
}

describe("ResumesPage", () => {
  beforeEach(() => {
    candidatesListMock.mockReset();
    jobsListMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows loading then renders latest resume rows, candidate details, links, and job options", async () => {
    const pending = deferred<CandidateListResponse>();
    candidatesListMock.mockReturnValueOnce(pending.promise);
    jobsListMock.mockResolvedValueOnce(jobsResponse());
    renderPage();

    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading resumes..."
    );
    expect(
      screen.getByRole("heading", { name: "Resume uploads" })
    ).toBeInTheDocument();

    await act(async () => {
      pending.resolve(
        makeCandidateList(
          [
            makeCandidateSummary({
              resume_count: 2,
              skills: ["Python", "PostgreSQL", "FastAPI", "Docker"],
            }),
          ],
          { total: 1, total_pages: 1 }
        )
      );
    });

    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getByText("2 resumes")).toBeInTheDocument();
    expect(screen.getByText("Python")).toBeInTheDocument();
    expect(screen.getByText("PostgreSQL")).toBeInTheDocument();
    expect(screen.getByText("FastAPI")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
    expect(screen.queryByText("Docker")).not.toBeInTheDocument();
    expect(screen.getByText("1 candidate resume found")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Resumes list" });
    expect(within(table).getByText("Completed")).toBeInTheDocument();
    expect(within(table).getByText("Extracted")).toBeInTheDocument();

    const resumeLink = screen.getByRole("link", {
      name: "View resume for Ada Lovelace",
    });
    expect(resumeLink).toHaveAttribute("href", "/resumes/resume-1");

    expect(
      await screen.findByRole("option", {
        name: "Senior Backend Engineer",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "Data Engineer" })
    ).toBeInTheDocument();

    expect(jobsListMock).toHaveBeenCalledWith(
      {
        page: 1,
        page_size: 100,
        sort_by: "created_at",
        sort_order: "desc",
      },
      expect.any(AbortSignal)
    );
    expect(candidatesListMock).toHaveBeenCalledWith(
      {
        page: 1,
        page_size: 20,
        search: undefined,
        job_id: undefined,
        extraction_status: undefined,
        sort_by: "created_at",
        sort_order: "desc",
      },
      expect.any(AbortSignal)
    );
  });

  it("debounces search, applies filters, paginates, changes page size, and clears filters", async () => {
    candidatesListMock.mockImplementation(
      async (params?: CandidateListParams): Promise<CandidateListResponse> => {
        const page = params?.page ?? 1;
        const pageSize = params?.page_size ?? 20;
        return makeCandidateList([makeCandidateSummary()], {
          page,
          page_size: pageSize,
          total: 45,
          total_pages: 3,
          has_next: page < 3,
          has_previous: page > 1,
        });
      }
    );
    jobsListMock.mockResolvedValueOnce(jobsResponse());
    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText("45 candidate resumes found")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Page 1 of 3", { selector: "span" })
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() =>
      expect(lastCandidateParams()).toMatchObject({ page: 2 })
    );
    expect(
      await screen.findByText("Page 2 of 3", { selector: "span" })
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Search candidates"), "ADA");
    await waitFor(
      () =>
        expect(lastCandidateParams()).toMatchObject({
          search: "ADA",
          page: 1,
        }),
      { timeout: 1500 }
    );

    await user.selectOptions(screen.getByLabelText("Job"), "job-2");
    await waitFor(() =>
      expect(lastCandidateParams()).toMatchObject({
        search: "ADA",
        job_id: "job-2",
        page: 1,
      })
    );

    await user.selectOptions(
      screen.getByLabelText("Extraction status"),
      "processing"
    );
    await waitFor(() =>
      expect(lastCandidateParams()).toMatchObject({
        search: "ADA",
        job_id: "job-2",
        extraction_status: "processing",
        page: 1,
      })
    );

    await user.click(
      screen.getByRole("button", { name: "Clear filters" })
    );
    await waitFor(() =>
      expect(lastCandidateParams()).toMatchObject({
        search: undefined,
        job_id: undefined,
        extraction_status: undefined,
        page: 1,
      })
    );
    expect(screen.getByLabelText("Search candidates")).toHaveValue("");
    expect(
      screen.queryByRole("button", { name: "Clear filters" })
    ).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Rows per page"), "50");
    await waitFor(() =>
      expect(lastCandidateParams()).toMatchObject({
        page: 1,
        page_size: 50,
      })
    );
  });

  it("shows a filtered empty state and clears filters back to results", async () => {
    candidatesListMock.mockImplementation(
      async (params?: CandidateListParams): Promise<CandidateListResponse> => {
        if (params?.search === "nobody") {
          return makeCandidateList([], {
            total: 0,
            total_pages: 0,
            has_next: false,
            has_previous: false,
          });
        }
        return makeCandidateList([makeCandidateSummary()], {
          total: 1,
          total_pages: 1,
        });
      }
    );
    jobsListMock.mockResolvedValueOnce(jobsResponse());
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Search candidates"), "nobody");
    expect(
      await screen.findByText(
        "No candidate resumes match your filters",
        {},
        { timeout: 1500 }
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Try adjusting your search, job, or extraction status filters."
      )
    ).toBeInTheDocument();

    const clearButtons = screen.getAllByRole("button", {
      name: "Clear filters",
    });
    await user.click(clearButtons[0]);
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByLabelText("Search candidates")).toHaveValue("");
  });

  it("shows the unfiltered empty state and opens the upload dialog", async () => {
    candidatesListMock.mockResolvedValueOnce(
      makeCandidateList([], {
        total: 0,
        total_pages: 0,
        has_next: false,
        has_previous: false,
      })
    );
    jobsListMock.mockResolvedValueOnce(jobsResponse());
    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText("No resumes uploaded yet")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Upload PDF resumes for an active job to start processing and candidate extraction."
      )
    ).toBeInTheDocument();

    const uploadButtons = screen.getAllByRole("button", {
      name: "Upload resumes",
    });
    expect(uploadButtons.length).toBeGreaterThanOrEqual(2);
    await user.click(uploadButtons[0]);

    const dialog = await screen.findByRole("dialog", {
      name: "Upload resumes",
    });
    expect(
      within(dialog).getByRole("option", {
        name: "Senior Backend Engineer",
      })
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Close dialog" })
    );
    expect(
      screen.queryByRole("dialog", { name: "Upload resumes" })
    ).not.toBeInTheDocument();
  });

  it("shows a candidate load error and retries", async () => {
    candidatesListMock
      .mockRejectedValueOnce(new Error("Resumes offline"))
      .mockResolvedValueOnce(
        makeCandidateList([makeCandidateSummary()], {
          total: 1,
          total_pages: 1,
        })
      );
    jobsListMock.mockResolvedValueOnce(jobsResponse());
    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText("Failed to load resumes")
    ).toBeInTheDocument();
    expect(screen.getByText("Resumes offline")).toBeInTheDocument();
    expect(screen.getByText("Unable to load resumes")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(candidatesListMock).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByText("Failed to load resumes")
    ).not.toBeInTheDocument();
  });

  it("warns when jobs fail to load and retries the job list", async () => {
    candidatesListMock.mockResolvedValueOnce(
      makeCandidateList([makeCandidateSummary()], {
        total: 1,
        total_pages: 1,
      })
    );
    jobsListMock
      .mockRejectedValueOnce(new Error("Jobs offline"))
      .mockResolvedValueOnce(jobsResponse());
    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText("Unable to load jobs")
    ).toBeInTheDocument();
    expect(screen.getByText("Jobs offline")).toBeInTheDocument();
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry jobs" }));

    expect(
      await screen.findByRole("option", {
        name: "Senior Backend Engineer",
      })
    ).toBeInTheDocument();
    expect(jobsListMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Unable to load jobs")).not.toBeInTheDocument();
  });

  it("polls active statuses until terminal and then stops", async () => {
    vi.useFakeTimers();
    candidatesListMock
      .mockResolvedValueOnce(
        makeCandidateList([activeCandidate()], {
          total: 1,
          total_pages: 1,
        })
      )
      .mockResolvedValueOnce(
        makeCandidateList([makeCandidateSummary()], {
          total: 1,
          total_pages: 1,
        })
      );
    jobsListMock.mockResolvedValueOnce(jobsResponse());
    renderPage();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(candidatesListMock).toHaveBeenCalledTimes(1);
    const table = screen.getByRole("table", { name: "Resumes list" });
    expect(within(table).queryByText("Completed")).not.toBeInTheDocument();
    expect(within(table).queryByText("Extracted")).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS);
    });

    expect(candidatesListMock).toHaveBeenCalledTimes(2);
    expect(within(table).getByText("Completed")).toBeInTheDocument();
    expect(within(table).getByText("Extracted")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS * 3);
    });
    expect(candidatesListMock).toHaveBeenCalledTimes(2);
  });

  it("pauses polling on failure and resumes through manual retry", async () => {
    vi.useFakeTimers();
    candidatesListMock
      .mockResolvedValueOnce(
        makeCandidateList([activeCandidate()], {
          total: 1,
          total_pages: 1,
        })
      )
      .mockRejectedValueOnce(new Error("Poll offline"))
      .mockResolvedValueOnce(
        makeCandidateList([makeCandidateSummary()], {
          total: 1,
          total_pages: 1,
        })
      );
    jobsListMock.mockResolvedValueOnce(jobsResponse());
    renderPage();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS);
    });

    expect(candidatesListMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Status refresh failed")).toBeInTheDocument();
    expect(screen.getByText("Poll offline")).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS * 3);
    });
    expect(candidatesListMock).toHaveBeenCalledTimes(2);

    fireEvent.click(
      screen.getByRole("button", { name: "Retry status check" })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(candidatesListMock).toHaveBeenCalledTimes(3);
    const table = screen.getByRole("table", { name: "Resumes list" });
    expect(within(table).getByText("Completed")).toBeInTheDocument();
    expect(within(table).getByText("Extracted")).toBeInTheDocument();
    expect(
      screen.queryByText("Status refresh failed")
    ).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(RESUME_POLL_INTERVAL_MS * 3);
    });
    expect(candidatesListMock).toHaveBeenCalledTimes(3);
  });
});

