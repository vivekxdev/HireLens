import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { CandidateWorkflowPanel } from "@/components/workflow/candidate-workflow-panel";
import { ShortlistPanel } from "@/components/workflow/shortlist-panel";
import { WorkflowHistoryTimeline } from "@/components/workflow/workflow-history-timeline";
import { ApiError } from "@/lib/api/errors";
import { workflowApi } from "@/lib/api/services";
import {
  ALLOWED_TRANSITIONS,
  deriveCurrentStatusFromHistory,
  formatRecruiterActor,
  getAvailableDecisions,
  isTerminalStatus,
} from "@/lib/workflow/labels";
import type {
  CandidateApplicationHistoryRead,
  CandidateApplicationRead,
} from "@/lib/types/api";

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    user: {
      id: "recruiter-self",
      org_id: "org-1",
      email: "me@acme.example.com",
      role: "recruiter",
      created_at: "2026-12-01T00:00:00Z",
    },
  }),
}));

vi.mock("@/lib/api/services", () => ({
  workflowApi: {
    getHistory: vi.fn(),
    addToShortlist: vi.fn(),
    removeFromShortlist: vi.fn(),
    listShortlist: vi.fn(),
    updateStatus: vi.fn(),
    recordDecision: vi.fn(),
  },
}));

const getHistoryMock = vi.mocked(workflowApi.getHistory);
const addToShortlistMock = vi.mocked(workflowApi.addToShortlist);
const removeFromShortlistMock = vi.mocked(workflowApi.removeFromShortlist);
const listShortlistMock = vi.mocked(workflowApi.listShortlist);
const updateStatusMock = vi.mocked(workflowApi.updateStatus);
const recordDecisionMock = vi.mocked(workflowApi.recordDecision);

function makeApp(
  status: CandidateApplicationRead["status"]
): CandidateApplicationRead {
  return {
    id: "app-1",
    org_id: "org-1",
    job_id: "job-1",
    candidate_id: "cand-1",
    status,
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-20T10:05:00Z",
  };
}

function makeHistoryItem(
  overrides: Partial<CandidateApplicationHistoryRead> = {}
): CandidateApplicationHistoryRead {
  return {
    id: "hist-1",
    org_id: "org-1",
    job_id: "job-1",
    candidate_id: "cand-1",
    previous_status: "new",
    new_status: "shortlisted",
    action: "shortlist_added",
    reason: null,
    recruiter_user_id: "recruiter-self",
    created_at: "2026-12-20T10:05:00Z",
    ...overrides,
  };
}

function renderWithToast(ui: React.ReactElement) {
  return render(<ToastProvider>{ui}</ToastProvider>);
}

describe("Phase 8 workflow labels", () => {
  it("matches backend transition and decision rules exactly", () => {
    expect(ALLOWED_TRANSITIONS.new).toEqual([
      "shortlisted",
      "rejected",
      "withdrawn",
    ]);
    expect(ALLOWED_TRANSITIONS.shortlisted).toEqual([
      "interview",
      "rejected",
      "withdrawn",
      "new",
    ]);
    expect(ALLOWED_TRANSITIONS.hired).toEqual([]);
    expect(ALLOWED_TRANSITIONS.rejected).toEqual([]);
    expect(ALLOWED_TRANSITIONS.withdrawn).toEqual([]);
    expect(isTerminalStatus("hired")).toBe(true);
    expect(isTerminalStatus("shortlisted")).toBe(false);
    expect(getAvailableDecisions("new")).toEqual(["reject", "withdraw"]);
    expect(getAvailableDecisions("shortlisted")).toEqual([
      "move_to_interview",
      "reject",
      "withdraw",
    ]);
    expect(getAvailableDecisions("interview")).toEqual([
      "select",
      "reject",
      "withdraw",
    ]);
    expect(getAvailableDecisions("selected")).toEqual([
      "hire",
      "reject",
      "withdraw",
    ]);
    expect(deriveCurrentStatusFromHistory([])).toBe("new");
    expect(
      deriveCurrentStatusFromHistory([
        makeHistoryItem({ previous_status: "new", new_status: "shortlisted" }),
        makeHistoryItem({
          id: "hist-2",
          previous_status: "shortlisted",
          new_status: "interview",
        }),
      ])
    ).toBe("interview");
    expect(formatRecruiterActor("recruiter-self", "recruiter-self")).toBe(
      "You"
    );
    expect(
      formatRecruiterActor("12345678-aaaa-bbbb-cccc-123456789012", "other")
    ).toBe("Recruiter (12345678…)");
  });
});

describe("CandidateWorkflowPanel", () => {
  beforeEach(() => {
    getHistoryMock.mockReset();
    addToShortlistMock.mockReset();
    removeFromShortlistMock.mockReset();
    updateStatusMock.mockReset();
    recordDecisionMock.mockReset();
  });

  it("loads empty history as New status and shortlists candidate cleanly", async () => {
    const onChanged = vi.fn();
    getHistoryMock
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: "cand-1",
        items: [],
        total: 0,
      })
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: "cand-1",
        items: [makeHistoryItem()],
        total: 1,
      });
    addToShortlistMock.mockResolvedValueOnce(makeApp("shortlisted"));

    const user = userEvent.setup();
    renderWithToast(
      <CandidateWorkflowPanel
        jobId="job-1"
        jobTitle="Senior Backend Engineer"
        candidateId="cand-1"
        candidateName="Ada Lovelace"
        onWorkflowChanged={onChanged}
      />
    );

    expect(
      await screen.findByText("No workflow actions recorded yet")
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Shortlist candidate" })
    );

    await waitFor(() =>
      expect(addToShortlistMock).toHaveBeenCalledWith("job-1", "cand-1")
    );
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Added to shortlist")).toBeInTheDocument();
  });

  it("removes from shortlist after confirmation dialog", async () => {
    const onChanged = vi.fn();
    getHistoryMock
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: "cand-1",
        items: [makeHistoryItem()],
        total: 1,
      })
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: "cand-1",
        items: [
          makeHistoryItem(),
          makeHistoryItem({
            id: "hist-2",
            previous_status: "shortlisted",
            new_status: "new",
            action: "shortlist_removed",
          }),
        ],
        total: 2,
      });
    removeFromShortlistMock.mockResolvedValueOnce(undefined);

    const user = userEvent.setup();
    renderWithToast(
      <CandidateWorkflowPanel
        jobId="job-1"
        jobTitle="Senior Backend Engineer"
        candidateId="cand-1"
        candidateName="Ada Lovelace"
        onWorkflowChanged={onChanged}
      />
    );

    await user.click(
      await screen.findByRole("button", { name: "Remove from shortlist" })
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Remove from shortlist" })
    );

    await waitFor(() =>
      expect(removeFromShortlistMock).toHaveBeenCalledWith("job-1", "cand-1")
    );
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("records explicit hiring decisions with optional reason and handles errors without losing notes", async () => {
    getHistoryMock
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: "cand-1",
        items: [makeHistoryItem()],
        total: 1,
      })
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: "cand-1",
        items: [
          makeHistoryItem(),
          makeHistoryItem({
            id: "hist-2",
            previous_status: "shortlisted",
            new_status: "interview",
            action: "move_to_interview",
            reason: "Strong distributed systems experience",
          }),
        ],
        total: 2,
      });

    recordDecisionMock
      .mockRejectedValueOnce(new ApiError("Admin or recruiter role required", 403))
      .mockResolvedValueOnce({
        application: makeApp("interview"),
        history: makeHistoryItem({
          id: "hist-2",
          previous_status: "shortlisted",
          new_status: "interview",
          action: "move_to_interview",
          reason: "Strong distributed systems experience",
        }),
      });

    const user = userEvent.setup();
    renderWithToast(
      <CandidateWorkflowPanel
        jobId="job-1"
        candidateId="cand-1"
        candidateName="Ada Lovelace"
      />
    );

    await user.click(
      await screen.findByRole("button", { name: "Move to interview" })
    );
    const dialog = await screen.findByRole("dialog");
    const reasonBox = within(dialog).getByLabelText(/decision note/i);
    await user.type(reasonBox, "Strong distributed systems experience");
    await user.click(
      within(dialog).getByRole("button", { name: "Move to interview" })
    );

    expect(
      await within(dialog).findByText("Admin or recruiter role required")
    ).toBeInTheDocument();
    // Reason is preserved after failed mutation
    expect(reasonBox).toHaveValue("Strong distributed systems experience");

    await user.click(
      within(dialog).getByRole("button", { name: "Move to interview" })
    );
    await waitFor(() =>
      expect(recordDecisionMock).toHaveBeenLastCalledWith("job-1", "cand-1", {
        decision: "move_to_interview",
        reason: "Strong distributed systems experience",
      })
    );
    expect(
      await screen.findByText("Strong distributed systems experience")
    ).toBeInTheDocument();
  });

  it("updates status directly via workflowApi.updateStatus with null reason when blank", async () => {
    getHistoryMock
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: "cand-1",
        items: [],
        total: 0,
      })
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: "cand-1",
        items: [makeHistoryItem()],
        total: 1,
      });
    updateStatusMock.mockResolvedValueOnce(makeApp("shortlisted"));

    const user = userEvent.setup();
    renderWithToast(
      <CandidateWorkflowPanel
        jobId="job-1"
        candidateId="cand-1"
        candidateName="Ada Lovelace"
      />
    );

    const select = await screen.findByLabelText(/or update status directly/i);
    await user.selectOptions(select, "shortlisted");
    await user.click(screen.getByRole("button", { name: "Update status" }));

    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Save status" }));

    await waitFor(() =>
      expect(updateStatusMock).toHaveBeenCalledWith("job-1", "cand-1", {
        status: "shortlisted",
        reason: null,
      })
    );
  });

  it("locks terminal statuses and prevents further mutations", async () => {
    getHistoryMock.mockResolvedValueOnce({
      job_id: "job-1",
      candidate_id: "cand-1",
      items: [
        makeHistoryItem({
          previous_status: "new",
          new_status: "rejected",
          action: "reject",
          reason: "Role filled internally",
        }),
      ],
      total: 1,
    });

    renderWithToast(
      <CandidateWorkflowPanel
        jobId="job-1"
        candidateId="cand-1"
        candidateName="Ada Lovelace"
      />
    );

    expect(await screen.findByText(/Final status/i)).toBeInTheDocument();
    expect(
      screen.getByText(/No further workflow transitions are permitted/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Shortlist candidate" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Reject" })
    ).not.toBeInTheDocument();
  });

  it("prevents duplicate shortlist submissions while mutation is pending", async () => {
    let resolveAdd!: (val: CandidateApplicationRead) => void;
    addToShortlistMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAdd = resolve;
      })
    );
    getHistoryMock.mockResolvedValue({
      job_id: "job-1",
      candidate_id: "cand-1",
      items: [],
      total: 0,
    });

    const user = userEvent.setup();
    renderWithToast(
      <CandidateWorkflowPanel
        jobId="job-1"
        candidateId="cand-1"
        candidateName="Ada Lovelace"
      />
    );

    const btn = await screen.findByRole("button", {
      name: "Shortlist candidate",
    });
    await user.click(btn);
    expect(btn).toBeDisabled();
    await user.click(btn);
    expect(addToShortlistMock).toHaveBeenCalledTimes(1);

    resolveAdd(makeApp("shortlisted"));
    await waitFor(() =>
      expect(
        screen.getAllByText(/is now shortlisted/i).length
      ).toBeGreaterThanOrEqual(1)
    );
  });

  it("disables workflow without calling backend when job is archived", () => {
    renderWithToast(
      <CandidateWorkflowPanel
        jobId="job-1"
        jobTitle="Archived Role"
        candidateId="cand-1"
        candidateName="Ada Lovelace"
        archived
      />
    );

    expect(
      screen.getByText("Workflow unavailable for archived job")
    ).toBeInTheDocument();
    expect(getHistoryMock).not.toHaveBeenCalled();
  });

  it("shows error state and retries when history API fails with 401 or network error", async () => {
    getHistoryMock
      .mockRejectedValueOnce(new ApiError("Could not validate credentials", 401))
      .mockResolvedValueOnce({
        job_id: "job-1",
        candidate_id: "cand-1",
        items: [],
        total: 0,
      });

    const user = userEvent.setup();
    renderWithToast(
      <CandidateWorkflowPanel
        jobId="job-1"
        candidateId="cand-1"
        candidateName="Ada Lovelace"
      />
    );

    expect(
      await screen.findByText("Could not validate credentials")
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("No workflow actions recorded yet")
    ).toBeInTheDocument();
  });
});

describe("WorkflowHistoryTimeline", () => {
  it("renders transitions, actor labels, timestamps, and reasons", () => {
    render(
      <WorkflowHistoryTimeline
        currentUserId="recruiter-self"
        items={[
          makeHistoryItem({
            recruiter_user_id: "recruiter-self",
            reason: "Great Python depth",
          }),
          makeHistoryItem({
            id: "hist-2",
            previous_status: "shortlisted",
            new_status: "interview",
            action: "move_to_interview",
            recruiter_user_id: "99999999-aaaa-bbbb-cccc-123456789012",
            reason: null,
          }),
        ]}
      />
    );

    expect(screen.getByText("Added to shortlist")).toBeInTheDocument();
    expect(screen.getByText("Great Python depth")).toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();
    expect(screen.getByText("Moved to interview")).toBeInTheDocument();
    expect(screen.getByText("Recruiter (99999999…)")).toBeInTheDocument();
  });
});

describe("ShortlistPanel", () => {
  beforeEach(() => {
    listShortlistMock.mockReset();
    removeFromShortlistMock.mockReset();
  });

  it("renders shortlisted candidates and removes after confirmation", async () => {
    const onChanged = vi.fn();
    listShortlistMock
      .mockResolvedValueOnce({
        job_id: "job-1",
        items: [
          {
            application_id: "app-1",
            candidate_id: "cand-1",
            full_name: "Ada Lovelace",
            email: "ada@example.com",
            status: "shortlisted",
            created_at: "2026-12-20T10:00:00Z",
            updated_at: "2026-12-20T10:00:00Z",
          },
        ],
        total: 1,
        page: 1,
        page_size: 20,
        total_pages: 1,
        has_next: false,
        has_previous: false,
      })
      .mockResolvedValueOnce({
        job_id: "job-1",
        items: [],
        total: 0,
        page: 1,
        page_size: 20,
        total_pages: 0,
        has_next: false,
        has_previous: false,
      });
    removeFromShortlistMock.mockResolvedValueOnce(undefined);

    const user = userEvent.setup();
    renderWithToast(
      <ShortlistPanel jobId="job-1" onWorkflowChanged={onChanged} />
    );

    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));

    await waitFor(() =>
      expect(removeFromShortlistMock).toHaveBeenCalledWith("job-1", "cand-1")
    );
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText("No shortlisted candidates yet")
    ).toBeInTheDocument();
  });
});
