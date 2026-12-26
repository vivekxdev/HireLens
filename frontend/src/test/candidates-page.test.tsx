import * as React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CandidatesPage from "@/app/(app)/candidates/page";
import { ToastProvider } from "@/components/ui/toast";
import { candidatesApi, jobsApi } from "@/lib/api/services";
import { RESUME_POLL_INTERVAL_MS } from "@/lib/resumes/labels";
import type {
  CandidateListParams,
  CandidateListResponse,
  JobListResponse,
} from "@/lib/types/api";
import { makeJob, makeJobList } from "@/test/jobs-fixtures";
import {
  makeCandidateList,
  makeCandidateSummary,
} from "@/test/resumes-fixtures";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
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
      email: "admin@example.com",
      first_name: "Admin",
      role: "admin",
      is_active: true,
      created_at: "2026-12-01T00:00:00Z",
    },
    status: "authenticated",
  }),
}));

vi.mock("@/lib/api/services", () => ({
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
}));

const candidatesListMock = vi.mocked(candidatesApi.list);
const jobsListMock = vi.mocked(jobsApi.list);

function jobsResponse(): JobListResponse {
  return makeJobList([
    makeJob({ id: "job-1", title: "Senior Backend Engineer" }),
    makeJob({ id: "job-2", title: "Data Engineer" }),
  ]);
}

function renderPage() {
  return render(
    <ToastProvider>
      <CandidatesPage />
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

describe("CandidatesPage", () => {
  beforeEach(() => {
    candidatesListMock.mockReset();
    jobsListMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows loading then renders candidate rows, skills, statuses, links, and job options", async () => {
    const pending = deferred<CandidateListResponse>();
    candidatesListMock.mockReturnValueOnce(pending.promise);
    jobsListMock.mockResolvedValueOnce(jobsResponse());
    renderPage();

    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading candidates..."
    );
    expect(
      screen.getByRole("heading", { name: "Candidates" })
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
    expect(screen.getByText("1 candidate found")).toBeInTheDocument();

    const table = screen.getByRole("table", { name: "Candidates list" });
    expect(within(table).getByText("Python")).toBeInTheDocument();
    expect(within(table).getByText("PostgreSQL")).toBeInTheDocument();
    expect(within(table).getByText("FastAPI")).toBeInTheDocument();
    expect(within(table).getByText("+1")).toBeInTheDocument();
    expect(within(table).queryByText("Docker")).not.toBeInTheDocument();
    expect(
      within(table).getByRole("link", { name: "Senior Backend Engineer" })
    ).toHaveAttribute("href", "/jobs/job-1");
    expect(within(table).getByText("Completed")).toBeInTheDocument();
    expect(within(table).getByText("Extracted")).toBeInTheDocument();

    expect(
      screen.getByText(/Work experience duration is not included in the candidates list API summary/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Total candidates")).toBeInTheDocument();
    expect(screen.getByText("Extracted (this page)")).toBeInTheDocument();
    expect(screen.getByText("Active processing")).toBeInTheDocument();
    expect(screen.getByText("Resumes (this page)")).toBeInTheDocument();

    const profileLink = screen.getByRole("link", {
      name: "View candidate profile for Ada Lovelace",
    });
    expect(profileLink).toHaveAttribute("href", "/candidates/candidate-1");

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
        skill: undefined,
        job_id: undefined,
        extraction_status: undefined,
        sort_by: "created_at",
        sort_order: "desc",
      },
      expect.any(AbortSignal)
    );
  });

  it("debounces search and skill filters, applies filters, paginates, changes page size, and clears filters", async () => {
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
    renderPage();

    expect(
      await screen.findByText("45 candidates found")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Page 1 of 3", { selector: "span" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() =>
      expect(lastCandidateParams()).toMatchObject({ page: 2 })
    );
    expect(
      await screen.findByText("Page 2 of 3", { selector: "span" })
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search candidates"), {
      target: { value: "ADA" },
    });
    await waitFor(
      () =>
        expect(lastCandidateParams()).toMatchObject({
          search: "ADA",
          page: 1,
        }),
      { timeout: 1500 }
    );

    fireEvent.change(screen.getByLabelText("Skill"), {
      target: { value: "Python" },
    });
    await waitFor(
      () =>
        expect(lastCandidateParams()).toMatchObject({
          search: "ADA",
          skill: "Python",
          page: 1,
        }),
      { timeout: 1500 }
    );

    fireEvent.change(screen.getByLabelText("Job"), {
      target: { value: "job-2" },
    });
    await waitFor(() =>
      expect(lastCandidateParams()).toMatchObject({
        search: "ADA",
        skill: "Python",
        job_id: "job-2",
        page: 1,
      })
    );

    fireEvent.change(screen.getByLabelText("Extraction status"), {
      target: { value: "processing" },
    });
    await waitFor(() =>
      expect(lastCandidateParams()).toMatchObject({
        search: "ADA",
        skill: "Python",
        job_id: "job-2",
        extraction_status: "processing",
        page: 1,
      })
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() =>
      expect(lastCandidateParams()).toMatchObject({
        search: undefined,
        skill: undefined,
        job_id: undefined,
        extraction_status: undefined,
        page: 1,
      })
    );
    expect(screen.getByLabelText("Search candidates")).toHaveValue("");
    expect(screen.getByLabelText("Skill")).toHaveValue("");
    expect(
      screen.queryByRole("button", { name: "Clear filters" })
    ).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Rows per page"), {
      target: { value: "50" },
    });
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
    renderPage();

    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search candidates"), {
      target: { value: "nobody" },
    });
    expect(
      await screen.findByText(
        "No candidates match your filters",
        {},
        { timeout: 1500 }
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Try adjusting your search, skill, job, or extraction status filters."
      )
    ).toBeInTheDocument();

    const clearButtons = screen.getAllByRole("button", {
      name: "Clear filters",
    });
    fireEvent.click(clearButtons[0]);
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByLabelText("Search candidates")).toHaveValue("");
  });

  it("shows the unfiltered empty state", async () => {
    candidatesListMock.mockResolvedValueOnce(
      makeCandidateList([], {
        total: 0,
        total_pages: 0,
        has_next: false,
        has_previous: false,
      })
    );
    jobsListMock.mockResolvedValueOnce(jobsResponse());
    renderPage();

    expect(
      await screen.findByText("No candidates yet")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Candidates appear here after resumes are uploaded and extracted for a job."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear filters" })
    ).not.toBeInTheDocument();
  });

  it("shows a candidate load error and retries", async () => {
    candidatesListMock
      .mockRejectedValueOnce(new Error("Candidates offline"))
      .mockResolvedValueOnce(
        makeCandidateList([makeCandidateSummary()], {
          total: 1,
          total_pages: 1,
        })
      );
    jobsListMock.mockResolvedValueOnce(jobsResponse());
    renderPage();

    expect(
      await screen.findByText("Failed to load candidates")
    ).toBeInTheDocument();
    expect(screen.getByText("Candidates offline")).toBeInTheDocument();
    expect(screen.getByText("Unable to load candidates")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(candidatesListMock).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByText("Failed to load candidates")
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
    renderPage();

    expect(
      await screen.findByText("Unable to load jobs")
    ).toBeInTheDocument();
    expect(screen.getByText("Jobs offline")).toBeInTheDocument();
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry jobs" }));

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
    const base = makeCandidateSummary();
    const activeCandidate = makeCandidateSummary({
      latest_resume: {
        ...base.latest_resume!,
        processing_status: "pending",
        processed_at: null,
      },
      extraction_status: "pending",
    });
    candidatesListMock
      .mockResolvedValueOnce(
        makeCandidateList([activeCandidate], {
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
    const table = screen.getByRole("table", { name: "Candidates list" });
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
    const base = makeCandidateSummary();
    const activeCandidate = makeCandidateSummary({
      latest_resume: {
        ...base.latest_resume!,
        processing_status: "pending",
        processed_at: null,
      },
      extraction_status: "pending",
    });
    candidatesListMock
      .mockResolvedValueOnce(
        makeCandidateList([activeCandidate], {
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
    const table = screen.getByRole("table", { name: "Candidates list" });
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
