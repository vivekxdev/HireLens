import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import JobDetailsPage from "@/app/(app)/jobs/[jobId]/page";
import { ToastProvider } from "@/components/ui/toast";
import { ApiError } from "@/lib/api/errors";
import { jobsApi, resumesApi } from "@/lib/api/services";
import {
  makeJob,
  makeUploadResponse,
} from "@/test/jobs-fixtures";
import { formatDateTime } from "@/lib/utils";

let currentJobId = "job-1";
const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useParams: () => ({ jobId: currentJobId }),
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
}));

vi.mock("@/lib/api/services", () => ({
  jobsApi: {
    get: vi.fn(),
    archive: vi.fn(),
  },
  resumesApi: {
    upload: vi.fn(),
  },
}));

const getMock = vi.mocked(jobsApi.get);
const archiveMock = vi.mocked(jobsApi.archive);
const uploadMock = vi.mocked(resumesApi.upload);

function renderPage() {
  return render(
    <ToastProvider>
      <JobDetailsPage />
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

describe("JobDetailsPage", () => {
  beforeEach(() => {
    currentJobId = "job-1";
    pushMock.mockReset();
    refreshMock.mockReset();
    getMock.mockReset();
    archiveMock.mockReset();
    uploadMock.mockReset();
  });

  it("shows loading then renders job details, skills, overview, and workflow actions", async () => {
    const pending = deferred<ReturnType<typeof makeJob>>();
    getMock.mockReturnValueOnce(pending.promise);
    const job = makeJob();
    renderPage();

    expect(screen.getByRole("status")).toHaveTextContent("Loading job...");
    pending.resolve(job);

    expect(
      await screen.findByRole("heading", { name: job.title })
    ).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith("job-1", expect.anything());
    expect(screen.getByText("Engineering · Remote")).toBeInTheDocument();
    const description = screen.getByText(/Build and maintain the APIs/);
    expect(description).toHaveTextContent(
      "Build and maintain the APIs that power our recruiting platform."
    );
    expect(description).toHaveTextContent(
      "Collaborate with product and design."
    );

    expect(screen.getByText("Python")).toBeInTheDocument();
    expect(screen.getAllByText("· Backend")).toHaveLength(2);
    expect(screen.getAllByText("Weight 3")).toHaveLength(1);
    expect(screen.getByText("PostgreSQL")).toBeInTheDocument();
    expect(screen.getByText("Weight 2")).toBeInTheDocument();
    expect(screen.getByText("FastAPI")).toBeInTheDocument();
    expect(screen.getByText("Weight 1")).toBeInTheDocument();
    expect(screen.getByText("AWS Certified Developer")).toBeInTheDocument();

    expect(screen.getByText("Full-time")).toBeInTheDocument();
    expect(screen.getByText("5–8 years")).toBeInTheDocument();
    expect(screen.getByText("Bachelor's")).toBeInTheDocument();
    expect(screen.getByText("Open")).toBeInTheDocument();
    expect(screen.getByText("Department")).toBeInTheDocument();
    expect(screen.getByText("Location")).toBeInTheDocument();
    expect(screen.getByText(formatDateTime(job.created_at))).toBeInTheDocument();
    expect(screen.getByText(formatDateTime(job.updated_at))).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "Edit job" })).toHaveAttribute(
      "href",
      "/jobs/job-1/edit"
    );
    expect(
      screen.getByRole("link", { name: "View matched candidates" })
    ).toHaveAttribute("href", "/jobs/job-1/matches");
    expect(screen.getByRole("button", { name: "Archive job" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Upload resumes" })
    ).toBeInTheDocument();
  });

  it("renders empty requirement and optional-field states", async () => {
    getMock.mockResolvedValueOnce(
      makeJob({
        department: null,
        location: null,
        employment_type: null,
        experience_min: null,
        experience_max: null,
        education_min_level: null,
        required_certifications: [],
        required_skills: [],
        preferred_skills: [],
        status: "closed",
      })
    );
    renderPage();

    expect(
      await screen.findByText("No department or location specified.")
    ).toBeInTheDocument();
    expect(screen.getByText("Closed")).toBeInTheDocument();
    expect(screen.getByText("No required skills specified.")).toBeInTheDocument();
    expect(screen.getByText("No preferred skills specified.")).toBeInTheDocument();
    expect(
      screen.getByText("No required certifications specified.")
    ).toBeInTheDocument();
    expect(screen.getAllByText("Not specified")).toHaveLength(5);
  });

  it("archives from details with confirmation and handles failure then success", async () => {
    const job = makeJob();
    getMock.mockResolvedValue(job);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: job.title });
    await user.click(screen.getByRole("button", { name: "Archive job" }));
    let dialog = screen.getByRole("dialog", { name: "Archive job?" });
    expect(within(dialog).getByText(/cannot be undone in HireLens/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(archiveMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Archive job" }));
    dialog = screen.getByRole("dialog", { name: "Archive job?" });
    archiveMock.mockRejectedValueOnce(new Error("Archive blocked"));
    await user.click(within(dialog).getByRole("button", { name: "Archive job" }));
    expect(await within(dialog).findByText("Archive blocked")).toBeInTheDocument();
    expect(await screen.findByText("Job could not be archived")).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();

    archiveMock.mockResolvedValueOnce(undefined);
    await user.click(within(dialog).getByRole("button", { name: "Archive job" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(await screen.findByText("Job archived")).toBeInTheDocument();
    expect(archiveMock).toHaveBeenCalledWith("job-1");
    expect(pushMock).toHaveBeenCalledWith("/jobs");
    expect(refreshMock).toHaveBeenCalled();
  });

  it("validates and uploads PDF resumes, showing per-file results", async () => {
    getMock.mockResolvedValue(makeJob());
    const response = makeUploadResponse();
    uploadMock.mockResolvedValueOnce(response);
    const user = userEvent.setup({ applyAccept: false });
    renderPage();

    await screen.findByRole("heading", { name: "Senior Backend Engineer" });
    await user.click(screen.getByRole("button", { name: "Upload resumes" }));
    const dialog = screen.getByRole("dialog", { name: "Upload resumes" });
    const input = within(dialog).getByLabelText(/Resume PDF files/);

    await user.upload(input, new File(["notes"], "notes.txt", { type: "text/plain" }));
    await user.click(within(dialog).getByRole("button", { name: "Upload PDFs" }));
    expect(
      await within(dialog).findByText("Only PDF files are allowed.")
    ).toBeInTheDocument();
    expect(uploadMock).not.toHaveBeenCalled();

    const pdf = new File(["%PDF-1.4"], "ada.pdf", { type: "application/pdf" });
    await user.upload(input, pdf);
    expect(within(dialog).getByText("ada.pdf")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Upload PDFs" }));

    await waitFor(() =>
      expect(uploadMock).toHaveBeenCalledWith("job-1", [pdf])
    );
    expect(
      await within(dialog).findByText("Upload complete: 1 accepted, 1 rejected")
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Accepted")).toBeInTheDocument();
    expect(within(dialog).getByText("Rejected")).toBeInTheDocument();
    expect(
      within(dialog).getByText("Duplicate resume already uploaded")
    ).toBeInTheDocument();
    expect(screen.getByText("1 resume uploaded")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows upload API failures inside the dialog", async () => {
    getMock.mockResolvedValue(makeJob());
    uploadMock.mockRejectedValueOnce(new Error("Upload service unavailable"));
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("heading", { name: "Senior Backend Engineer" });
    await user.click(screen.getByRole("button", { name: "Upload resumes" }));
    const dialog = screen.getByRole("dialog", { name: "Upload resumes" });
    await user.upload(
      within(dialog).getByLabelText(/Resume PDF files/),
      new File(["%PDF-1.4"], "ada.pdf", { type: "application/pdf" })
    );
    await user.click(within(dialog).getByRole("button", { name: "Upload PDFs" }));

    expect(
      await within(dialog).findByText("Upload service unavailable")
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Resume upload failed")
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Upload PDFs" })
    ).toBeEnabled();
  });

  it("recovers from load errors with retry", async () => {
    getMock
      .mockRejectedValueOnce(new Error("Temporary outage"))
      .mockResolvedValueOnce(makeJob());
    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText("Could not load job")
    ).toBeInTheDocument();
    expect(screen.getByText("Temporary outage")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "Senior Backend Engineer" })
    ).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledTimes(2);
  });

  it("shows a not found state for missing jobs", async () => {
    getMock.mockRejectedValueOnce(new ApiError("Job not found", 404));
    renderPage();

    expect(
      await screen.findByRole("heading", { name: "Job not found" })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to jobs" })).toHaveAttribute(
      "href",
      "/jobs"
    );
  });
});
