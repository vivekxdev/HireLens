import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import NewJobPage from "@/app/(app)/jobs/new/page";
import { ToastProvider } from "@/components/ui/toast";
import { jobsApi } from "@/lib/api/services";
import { makeJob } from "@/test/jobs-fixtures";

const pushMock = vi.fn();
const refreshMock = vi.fn();
const replaceMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock, replace: replaceMock }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/api/services", () => ({
  jobsApi: {
    create: vi.fn(),
  },
  templatesApi: {
    get: vi.fn(),
  },
}));

const createMock = vi.mocked(jobsApi.create);

function renderPage() {
  return render(
    <ToastProvider>
      <NewJobPage />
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

async function fillRequired(
  user: ReturnType<typeof userEvent.setup>
) {
  await user.type(screen.getByLabelText(/^Job title/), "Senior Backend Engineer");
  await user.type(
    screen.getByLabelText(/^Description/),
    "Build reliable APIs for hiring teams."
  );
}

describe("NewJobPage", () => {
  beforeEach(() => {
    pushMock.mockReset();
    refreshMock.mockReset();
    createMock.mockReset();
  });

  it("validates required fields and focuses the first invalid field", async () => {
    const user = userEvent.setup();
    renderPage();

    expect(
      screen.getByRole("heading", { name: "Create job" })
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create job" }));

    expect(screen.getByText("Job title is required.")).toBeInTheDocument();
    expect(screen.getByText("Job description is required.")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Job title/)).toHaveFocus();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("submits the trimmed payload, shows loading, and navigates to the created job", async () => {
    const pending = deferred<ReturnType<typeof makeJob>>();
    createMock.mockReturnValueOnce(pending.promise);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/^Job title/), "  Senior Backend Engineer  ");
    await user.type(screen.getByLabelText("Department"), " Engineering ");
    await user.type(screen.getByLabelText("Location"), " Remote ");
    await user.selectOptions(
      screen.getByLabelText("Employment type"),
      "full_time"
    );
    await user.type(
      screen.getByLabelText(/^Description/),
      " Build reliable APIs. "
    );
    await user.type(
      screen.getByLabelText("Minimum experience (years)"),
      "5"
    );
    await user.type(
      screen.getByLabelText("Maximum experience (years)"),
      "8"
    );
    await user.selectOptions(
      screen.getByLabelText("Minimum education level"),
      "bachelor"
    );
    await user.type(
      screen.getByLabelText("Required certifications and credentials"),
      "AWS Certified\nCKA\n"
    );

    await user.click(
      screen.getByRole("button", { name: "Add required skill" })
    );
    await user.type(
      screen.getByLabelText("Required skill 1 name"),
      " Python "
    );
    await user.type(
      screen.getByLabelText("Required skill 1 category"),
      " Backend "
    );
    await user.clear(screen.getByLabelText("Required skill 1 weight"));
    await user.type(
      screen.getByLabelText("Required skill 1 weight"),
      "3"
    );

    await user.click(
      screen.getByRole("button", { name: "Add preferred skill" })
    );
    await user.type(
      screen.getByLabelText("Preferred skill 1 name"),
      "FastAPI"
    );

    await user.click(screen.getByRole("button", { name: "Create job" }));

    await waitFor(() =>
      expect(createMock).toHaveBeenCalledWith({
        title: "Senior Backend Engineer",
        description: "Build reliable APIs.",
        department: "Engineering",
        location: "Remote",
        employment_type: "full_time",
        status: "open",
        experience_min: 5,
        experience_max: 8,
        education_min_level: "bachelor",
        required_certifications: ["AWS Certified", "CKA"],
        required_skills: [
          { name: "Python", category: "Backend", weight: 3 },
        ],
        preferred_skills: [
          { name: "FastAPI", category: null, weight: 1 },
        ],
      })
    );

    expect(
      screen.getByRole("button", { name: /Creating job/ })
    ).toBeDisabled();
    expect(screen.getByLabelText(/^Job title/)).toBeDisabled();

    pending.resolve(makeJob());

    expect(
      await screen.findByText("Senior Backend Engineer is ready for resumes and matching.")
    ).toBeInTheDocument();
    expect(screen.getByText("Job created")).toBeInTheDocument();
    expect(pushMock).toHaveBeenCalledWith("/jobs/job-1");
  });

  it("shows API submission errors and clears them when the form changes", async () => {
    createMock.mockRejectedValueOnce(new Error("Quota exceeded"));
    const user = userEvent.setup();
    renderPage();

    await fillRequired(user);
    await user.click(screen.getByRole("button", { name: "Create job" }));

    expect(
      await screen.findByText("Unable to save job")
    ).toBeInTheDocument();
    expect(screen.getByText("Quota exceeded")).toBeInTheDocument();
    expect(screen.getByText("Job could not be created")).toBeInTheDocument();
    expect(
      screen.getByText("Review the error details and try again.")
    ).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Create job" })).toBeEnabled();

    await user.type(screen.getByLabelText(/^Job title/), "!");
    expect(screen.queryByText("Quota exceeded")).not.toBeInTheDocument();
  });

  it("warns before unloading and confirms discarding dirty changes on cancel", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(pushMock).toHaveBeenCalledWith("/jobs");
    pushMock.mockClear();

    await user.type(screen.getByLabelText(/^Job title/), "Draft role");
    const beforeUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    let dialog = screen.getByRole("dialog", {
      name: "Discard unsaved changes?",
    });
    await user.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    dialog = screen.getByRole("dialog", { name: "Discard unsaved changes?" });
    await user.click(
      within(dialog).getByRole("button", { name: "Discard changes" })
    );
    expect(pushMock).toHaveBeenCalledWith("/jobs");
  });
});
