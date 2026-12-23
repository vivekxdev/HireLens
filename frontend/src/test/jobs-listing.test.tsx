import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import JobsPage from "@/app/(app)/jobs/page";
import { ToastProvider } from "@/components/ui/toast";
import { jobsApi } from "@/lib/api/services";
import { makeJob, makeJobList } from "@/test/jobs-fixtures";

let currentSearchParams = "";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(currentSearchParams),
}));

vi.mock("@/lib/api/services", () => ({
  jobsApi: {
    list: vi.fn(),
    archive: vi.fn(),
  },
}));

const listMock = vi.mocked(jobsApi.list);
const archiveMock = vi.mocked(jobsApi.archive);

function renderPage() {
  return render(
    <ToastProvider>
      <JobsPage />
    </ToastProvider>
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("JobsPage", () => {
  beforeEach(() => {
    currentSearchParams = "";
    listMock.mockReset();
    archiveMock.mockReset();
  });

  it("shows a loading state, then renders jobs with verified query defaults", async () => {
    const pending = deferred<ReturnType<typeof makeJobList>>();
    listMock.mockReturnValueOnce(pending.promise);
    const job = makeJob();
    renderPage();

    expect(screen.getByRole("status")).toHaveTextContent("Loading jobs...");
    pending.resolve(makeJobList([job], { total: 1 }));

    expect(
      await screen.findByRole("link", { name: job.title })
    ).toHaveAttribute("href", "/jobs/job-1");
    expect(screen.getByText("1 job found")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–1 of 1 job")).toBeInTheDocument();

    const rowsPerPage = screen.getByLabelText("Rows per page");
    expect(rowsPerPage).toHaveAttribute("name", "page_size");
    expect(rowsPerPage.getAttribute("id")).toBeTruthy();
    expect(screen.getByLabelText("Search jobs")).toHaveAttribute(
      "name",
      "search"
    );
    expect(screen.getByText("Engineering · Remote")).toBeInTheDocument();
    expect(screen.getByText("Full-time")).toBeInTheDocument();
    expect(screen.getByText("5–8 years")).toBeInTheDocument();
    expect(screen.getByText("2 required")).toBeInTheDocument();
    expect(screen.getByText("1 preferred")).toBeInTheDocument();
    const row = screen.getByRole("listitem");
    expect(within(row).getByText("Open")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: `View details for ${job.title}` })
    ).toHaveAttribute("href", "/jobs/job-1");
    expect(
      screen.getByRole("button", { name: `Archive ${job.title}` })
    ).toBeInTheDocument();

    expect(listMock).toHaveBeenCalledWith(
      {
        page: 1,
        page_size: 20,
        search: undefined,
        department: undefined,
        status: undefined,
        sort_by: "created_at",
        sort_order: "desc",
      },
      expect.anything()
    );
  });

  it("sends debounced search, department, status, and sort options", async () => {
    listMock.mockResolvedValue(makeJobList([makeJob()]));
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("link", { name: "Senior Backend Engineer" });

    await user.type(screen.getByLabelText("Search jobs"), "  backend  ");
    await user.type(screen.getByLabelText("Department"), "Engineering");
    await user.selectOptions(screen.getByLabelText("Status"), "closed");
    await user.selectOptions(screen.getByLabelText("Sort by"), "title");
    await user.selectOptions(screen.getByLabelText("Direction"), "asc");

    await waitFor(() => {
      expect(listMock).toHaveBeenLastCalledWith(
        {
          page: 1,
          page_size: 20,
          search: "backend",
          department: "Engineering",
          status: "closed",
          sort_by: "title",
          sort_order: "asc",
        },
        expect.anything()
      );
    });
  });

  it("paginates and resets to page one when page size changes", async () => {
    const jobs = Array.from({ length: 3 }, (_, index) =>
      makeJob({ id: `job-${index + 1}`, title: `Job ${index + 1}` })
    );
    listMock
      .mockResolvedValueOnce(
        makeJobList(jobs, {
          total: 25,
          page: 1,
          page_size: 20,
          total_pages: 2,
          has_next: true,
          has_previous: false,
        })
      )
      .mockResolvedValueOnce(
        makeJobList(jobs, {
          total: 25,
          page: 2,
          page_size: 20,
          total_pages: 2,
          has_next: false,
          has_previous: true,
        })
      )
      .mockResolvedValueOnce(
        makeJobList(jobs, {
          total: 25,
          page: 1,
          page_size: 10,
          total_pages: 3,
          has_next: true,
          has_previous: false,
        })
      );
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Showing 1–20 of 25 jobs")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.anything()
      )
    );
    expect(await screen.findByText("Showing 21–25 of 25 jobs")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Rows per page"), "10");
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, page_size: 10 }),
        expect.anything()
      )
    );
  });

  it("shows unfiltered and filtered empty states and clears filters", async () => {
    const emptyList = makeJobList([], {
      total: 0,
      page: 1,
      page_size: 20,
      total_pages: 0,
      has_next: false,
      has_previous: false,
    });
    listMock.mockResolvedValue(emptyList);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("No job postings yet")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Create job" })
    ).toHaveAttribute("href", "/jobs/new");

    await user.type(screen.getByLabelText("Search jobs"), "quantum");
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "quantum", page: 1 }),
        expect.anything()
      )
    );
    expect(
      await screen.findByText("No jobs match your filters")
    ).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Clear filters" })).toHaveLength(2);

    await user.click(
      screen.getAllByRole("button", { name: "Clear filters" })[0]
    );
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: undefined, department: undefined }),
        expect.anything()
      )
    );
    expect(screen.getByLabelText("Search jobs")).toHaveValue("");
  });

  it("shows an error with retry and supports manual refresh", async () => {
    listMock
      .mockRejectedValueOnce(new Error("Backend offline"))
      .mockResolvedValueOnce(makeJobList([makeJob()]));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Failed to load jobs")).toBeInTheDocument();
    expect(screen.getByText("Backend offline")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("link", { name: "Senior Backend Engineer" })
    ).toBeInTheDocument();
    expect(listMock).toHaveBeenCalledTimes(2);

    listMock.mockResolvedValueOnce(makeJobList([makeJob()]));
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(3));
  });

  it("confirms archive, handles cancellation and failure, and refreshes on success", async () => {
    const job = makeJob();
    listMock.mockResolvedValue(makeJobList([job]));
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: `Archive ${job.title}` })
    );
    let dialog = screen.getByRole("dialog", { name: "Archive job?" });
    expect(
      within(dialog).getByText(/cannot be undone in HireLens/i)
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(archiveMock).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole("button", { name: `Archive ${job.title}` })
    );
    dialog = screen.getByRole("dialog", { name: "Archive job?" });
    archiveMock.mockRejectedValueOnce(new Error("Archive blocked"));
    await user.click(within(dialog).getByRole("button", { name: "Archive job" }));
    expect(await within(dialog).findByText("Archive blocked")).toBeInTheDocument();
    expect(await screen.findByText("Job could not be archived")).toBeInTheDocument();
    expect(archiveMock).toHaveBeenCalledWith(job.id);

    archiveMock.mockResolvedValueOnce(undefined);
    await user.click(within(dialog).getByRole("button", { name: "Archive job" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(await screen.findByText("Job archived")).toBeInTheDocument();
    await waitFor(() => expect(listMock).toHaveBeenCalledTimes(2));
  });

  it("switches between All Jobs, Active Jobs, and Closed Jobs tabs and documents archive exclusion", async () => {
    listMock.mockResolvedValue(makeJobList([makeJob()]));
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Senior Backend Engineer");
    expect(
      screen.getByText(/Soft-archived jobs are excluded by the API/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Active Jobs" }));
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "open", page: 1 }),
        expect.anything()
      )
    );

    await user.click(screen.getByRole("tab", { name: "Closed Jobs" }));
    await waitFor(() =>
      expect(listMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "closed", page: 1 }),
        expect.anything()
      )
    );
    expect(
      await screen.findByRole("heading", { name: "Closed Jobs" })
    ).toBeInTheDocument();
  });

  it("loads /jobs?status=closed in a single filtered request without an initial unfiltered fetch", async () => {
    currentSearchParams = "status=closed";
    listMock.mockResolvedValueOnce(
      makeJobList(
        [
          makeJob({ id: "job-c1", title: "Closed Role A", status: "closed" }),
          makeJob({ id: "job-c2", title: "Closed Role B", status: "closed" }),
        ],
        { total: 2 }
      )
    );

    renderPage();

    expect(await screen.findByText("Closed Role A")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–2 of 2 jobs")).toBeInTheDocument();
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(listMock).toHaveBeenCalledWith(
      expect.objectContaining({ status: "closed", page: 1 }),
      expect.any(AbortSignal)
    );
  });
});
