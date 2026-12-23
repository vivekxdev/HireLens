import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EditJobPage from "@/app/(app)/jobs/[jobId]/edit/page";
import { ToastProvider } from "@/components/ui/toast";
import { ApiError } from "@/lib/api/errors";
import { jobsApi } from "@/lib/api/services";
import { makeJob } from "@/test/jobs-fixtures";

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
    update: vi.fn(),
  },
}));

const getMock = vi.mocked(jobsApi.get);
const updateMock = vi.mocked(jobsApi.update);

function renderPage() {
  return render(
    <ToastProvider>
      <EditJobPage />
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

describe("EditJobPage", () => {
  beforeEach(() => {
    currentJobId = "job-1";
    pushMock.mockReset();
    refreshMock.mockReset();
    getMock.mockReset();
    updateMock.mockReset();
  });

  it("shows loading then prefilled values and saves updates", async () => {
    const pendingLoad = deferred<ReturnType<typeof makeJob>>();
    getMock.mockReturnValueOnce(pendingLoad.promise);
    const pendingSave = deferred<ReturnType<typeof makeJob>>();
    updateMock.mockReturnValueOnce(pendingSave.promise);
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByRole("status")).toHaveTextContent("Loading job...");
    pendingLoad.resolve(makeJob());

    expect(
      await screen.findByRole("heading", { name: "Edit job" })
    ).toBeInTheDocument();
    expect(getMock).toHaveBeenCalledWith("job-1", expect.anything());
    expect(screen.getByLabelText(/^Job title/)).toHaveValue(
      "Senior Backend Engineer"
    );
    expect(screen.getByLabelText(/^Description/)).toHaveValue(
      "Build and maintain the APIs that power our recruiting platform.\nCollaborate with product and design."
    );
    expect(screen.getByLabelText("Department")).toHaveValue("Engineering");
    expect(screen.getByLabelText("Location")).toHaveValue("Remote");
    expect(screen.getByLabelText("Employment type")).toHaveValue("full_time");
    expect(screen.getByLabelText("Status")).toHaveValue("open");
    expect(screen.getByLabelText("Minimum experience (years)")).toHaveValue(5);
    expect(screen.getByLabelText("Maximum experience (years)")).toHaveValue(8);
    expect(screen.getByLabelText("Minimum education level")).toHaveValue(
      "bachelor"
    );
    expect(
      screen.getByLabelText("Required certifications and credentials")
    ).toHaveValue("AWS Certified Developer");
    expect(screen.getByLabelText("Required skill 1 name")).toHaveValue(
      "Python"
    );
    expect(screen.getByLabelText("Required skill 1 category")).toHaveValue(
      "Backend"
    );
    expect(screen.getByLabelText("Required skill 1 weight")).toHaveValue(3);
    expect(screen.getByLabelText("Preferred skill 1 name")).toHaveValue(
      "FastAPI"
    );

    await user.clear(screen.getByLabelText(/^Job title/));
    await user.type(screen.getByLabelText(/^Job title/), "Staff Backend Engineer");
    await user.selectOptions(screen.getByLabelText("Status"), "closed");
    await user.selectOptions(
      screen.getByLabelText("Employment type"),
      "contract"
    );
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(updateMock).toHaveBeenCalledWith("job-1", {
        title: "Staff Backend Engineer",
        description:
          "Build and maintain the APIs that power our recruiting platform.\nCollaborate with product and design.",
        department: "Engineering",
        location: "Remote",
        employment_type: "contract",
        status: "closed",
        experience_min: 5,
        experience_max: 8,
        education_min_level: "bachelor",
        required_certifications: ["AWS Certified Developer"],
        required_skills: [
          { name: "Python", category: "Backend", weight: 3 },
          { name: "PostgreSQL", category: "Database", weight: 2 },
        ],
        preferred_skills: [
          { name: "FastAPI", category: "Backend", weight: 1 },
        ],
      })
    );
    expect(
      screen.getByRole("button", { name: /Saving changes/ })
    ).toBeDisabled();

    pendingSave.resolve(makeJob({ title: "Staff Backend Engineer" }));

    expect(
      await screen.findByText("Staff Backend Engineer has been saved.")
    ).toBeInTheDocument();
    expect(screen.getByText("Job updated")).toBeInTheDocument();
    expect(pushMock).toHaveBeenCalledWith("/jobs/job-1");
    expect(refreshMock).toHaveBeenCalled();
  });

  it("keeps the form open and shows update errors", async () => {
    getMock.mockResolvedValueOnce(makeJob());
    updateMock.mockRejectedValueOnce(new Error("Conflict saving job"));
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText(/^Job title/);
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(
      await screen.findByText("Unable to save job")
    ).toBeInTheDocument();
    expect(screen.getByText("Conflict saving job")).toBeInTheDocument();
    expect(screen.getByText("Changes could not be saved")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("recovers from a load error with retry", async () => {
    getMock
      .mockRejectedValueOnce(new Error("Temporary outage"))
      .mockResolvedValueOnce(makeJob());
    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText("Could not load job")
    ).toBeInTheDocument();
    expect(screen.getByText("Temporary outage")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to jobs" })).toHaveAttribute(
      "href",
      "/jobs"
    );

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("heading", { name: "Edit job" })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^Job title/)).toHaveValue(
      "Senior Backend Engineer"
    );
    expect(getMock).toHaveBeenCalledTimes(2);
  });

  it("shows a not found state for missing jobs", async () => {
    getMock.mockRejectedValueOnce(new ApiError("Job not found", 404));
    renderPage();

    expect(await screen.findByText("Job not found")).toBeInTheDocument();
    expect(
      screen.getByText(/may have been archived or does not exist/i)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to jobs" })).toHaveAttribute(
      "href",
      "/jobs"
    );
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });

  it("confirms discarding dirty edits and navigates back to the job on cancel", async () => {
    getMock.mockResolvedValue(makeJob());
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText(/^Job title/);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(pushMock).toHaveBeenCalledWith("/jobs/job-1");
    pushMock.mockClear();

    await user.type(screen.getByLabelText("Location"), " - Europe");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    const dialog = screen.getByRole("dialog", {
      name: "Discard unsaved changes?",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Discard changes" })
    );
    expect(pushMock).toHaveBeenCalledWith("/jobs/job-1");
    expect(updateMock).not.toHaveBeenCalled();
  });
});
