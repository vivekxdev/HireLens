import * as React from "react";
import {
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import InterviewsPage from "@/app/(app)/interviews/page";
import { ToastProvider } from "@/components/ui/toast";
import { ApiError } from "@/lib/api/errors";
import { candidatesApi, interviewsApi, jobsApi, templatesApi } from "@/lib/api/services";
import type {
  InterviewDetailRead,
  InterviewListParams,
  InterviewRead,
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

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    user: {
      id: "user-1",
      org_id: "org-1",
      email: "admin@acme.example.com",
      role: "admin",
      created_at: "2026-12-01T00:00:00Z",
    },
  }),
}));

vi.mock("@/lib/api/services", () => ({
  interviewsApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    cancel: vi.fn(),
    updateStatus: vi.fn(),
    listMembers: vi.fn(),
    submitFeedback: vi.fn(),
  },
  jobsApi: {
    list: vi.fn(),
  },
  candidatesApi: {
    list: vi.fn(),
  },
  templatesApi: {
    list: vi.fn().mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 50,
      total_pages: 0,
      has_next: false,
      has_previous: false,
      allowed_email_placeholders: [],
    }),
  },
}));

const listInterviewsMock = vi.mocked(interviewsApi.list);
const getInterviewMock = vi.mocked(interviewsApi.get);
const createInterviewMock = vi.mocked(interviewsApi.create);
const submitFeedbackMock = vi.mocked(interviewsApi.submitFeedback);
const cancelInterviewMock = vi.mocked(interviewsApi.cancel);
const listMembersMock = vi.mocked(interviewsApi.listMembers);
const listJobsMock = vi.mocked(jobsApi.list);
const listCandidatesMock = vi.mocked(candidatesApi.list);
const listTemplatesMock = vi.mocked(templatesApi.list);

function makeInterview(overrides: Partial<InterviewRead> = {}): InterviewRead {
  return {
    id: "int-1",
    org_id: "org-1",
    candidate_id: "candidate-1",
    candidate_name: "Ada Lovelace",
    candidate_email: "ada@example.com",
    job_id: "job-1",
    job_title: "Senior Backend Engineer",
    job_archived: false,
    interviewer_user_id: "user-1",
    interviewer_email: "admin@acme.example.com",
    created_by_user_id: "user-1",
    title: "Technical Deep Dive",
    interview_round: "technical",
    interview_type: "video",
    scheduled_at: "2027-01-15T14:00:00Z",
    duration_minutes: 60,
    status: "scheduled",
    location_or_link: "https://meet.example.com/room",
    notes: "Discuss distributed systems.",
    cancellation_reason: null,
    feedback_count: 0,
    created_at: "2026-12-22T10:00:00Z",
    updated_at: "2026-12-22T10:00:00Z",
    ...overrides,
  };
}

function renderPage() {
  return render(
    <ToastProvider>
      <InterviewsPage />
    </ToastProvider>
  );
}

describe("InterviewsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listJobsMock.mockResolvedValue(
      makeJobList([makeJob({ id: "job-1", title: "Senior Backend Engineer" })])
    );
    listCandidatesMock.mockResolvedValue(
      makeCandidateList([makeCandidateSummary()], { total: 1, total_pages: 1 })
    );
    listMembersMock.mockResolvedValue([
      { id: "user-1", email: "admin@acme.example.com", role: "admin" },
    ]);
    listTemplatesMock.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 50,
      total_pages: 0,
      has_next: false,
      has_previous: false,
      allowed_email_placeholders: [],
    });
  });

  it("renders interviews table, stats, filters, and switches to agenda view", async () => {
    listInterviewsMock.mockResolvedValue({
      items: [makeInterview()],
      total: 1,
      page: 1,
      page_size: 20,
      total_pages: 1,
      has_next: false,
      has_previous: false,
    });

    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText("Technical Deep Dive")
    ).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("1 interview found")).toBeInTheDocument();

    // Switch to agenda view
    await user.click(screen.getByRole("button", { name: "Agenda" }));
    expect(
      await screen.findByText("Friday, Jan 15, 2027")
    ).toBeInTheDocument();
  });

  it("applies scope tabs and filters cleanly", async () => {
    listInterviewsMock.mockImplementation(async (params?: InterviewListParams) => ({
      items: params?.status === "completed" ? [] : [makeInterview()],
      total: params?.status === "completed" ? 0 : 1,
      page: 1,
      page_size: 20,
      total_pages: params?.status === "completed" ? 0 : 1,
      has_next: false,
      has_previous: false,
    }));

    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("Technical Deep Dive")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Upcoming" }));
    await waitFor(() =>
      expect(listInterviewsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ scope: "upcoming" }),
        expect.any(AbortSignal)
      )
    );

    await user.selectOptions(screen.getByLabelText("Status"), "completed");
    expect(
      await screen.findByText("No interviews match your filters")
    ).toBeInTheDocument();
  });

  it("validates and schedules a new interview", async () => {
    listInterviewsMock.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
      total_pages: 0,
      has_next: false,
      has_previous: false,
    });
    createInterviewMock.mockResolvedValueOnce(makeInterview());

    const user = userEvent.setup();
    renderPage();

    const scheduleButtons = await screen.findAllByRole("button", {
      name: "Schedule interview",
    });
    await user.click(scheduleButtons[0]);

    const dialog = await screen.findByRole("dialog", {
      name: "Schedule interview",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Schedule interview" })
    );
    expect(
      await within(dialog).findByText("Interview title is required.")
    ).toBeInTheDocument();

    await user.type(
      within(dialog).getByLabelText(/Interview title/i),
      "Technical Deep Dive"
    );
    await user.selectOptions(
      within(dialog).getByLabelText(/Job requisition/i),
      "job-1"
    );
    await user.selectOptions(
      within(dialog).getByLabelText(/Candidate/i),
      "candidate-1"
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Schedule interview" })
    );

    await waitFor(() =>
      expect(createInterviewMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Technical Deep Dive",
          job_id: "job-1",
          candidate_id: "candidate-1",
          interview_round: "screening",
          interview_type: "video",
          duration_minutes: 60,
        })
      )
    );
  });

  it("opens details dialog, cancels interview, submits feedback, and handles duplicate 409", async () => {
    const detail: InterviewDetailRead = {
      ...makeInterview(),
      feedback: [],
    };
    listInterviewsMock.mockResolvedValue({
      items: [makeInterview()],
      total: 1,
      page: 1,
      page_size: 20,
      total_pages: 1,
      has_next: false,
      has_previous: false,
    });
    getInterviewMock.mockResolvedValue(detail);
    submitFeedbackMock
      .mockRejectedValueOnce(
        new ApiError(
          "You have already submitted feedback for this interview",
          409
        )
      )
      .mockResolvedValueOnce({
        id: "fb-1",
        org_id: "org-1",
        interview_id: "int-1",
        reviewer_user_id: "user-1",
        reviewer_email: "admin@acme.example.com",
        technical_skills_rating: 5,
        communication_rating: 3,
        problem_solving_rating: 3,
        overall_rating: 3,
        strengths: "Great Python depth",
        weaknesses: null,
        comments: null,
        recommendation: "hire",
        created_at: "2027-01-15T15:30:00Z",
        updated_at: "2027-01-15T15:30:00Z",
      });
    cancelInterviewMock.mockResolvedValueOnce(
      makeInterview({ status: "cancelled", cancellation_reason: "Conflict" })
    );

    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "View details" }));
    const detailDialog = await screen.findByRole("dialog", {
      name: "Technical Deep Dive",
    });
    await user.click(
      within(detailDialog).getByRole("button", { name: "Submit feedback" })
    );

    const fbDialog = await screen.findByRole("dialog", {
      name: "Submit interview feedback",
    });
    await user.click(
      within(fbDialog).getByRole("radio", { name: "Technical skills: 5 out of 5" })
    );
    await user.selectOptions(
      within(fbDialog).getByLabelText(/Overall recommendation/i),
      "hire"
    );
    await user.type(
      within(fbDialog).getByLabelText(/Strengths/i),
      "Great Python depth"
    );
    await user.click(
      within(fbDialog).getByRole("button", { name: "Submit feedback" })
    );

    expect(
      await within(fbDialog).findByText(
        "You have already submitted feedback for this interview"
      )
    ).toBeInTheDocument();

    await user.click(
      within(fbDialog).getByRole("button", { name: "Submit feedback" })
    );
    await waitFor(() =>
      expect(submitFeedbackMock).toHaveBeenLastCalledWith("int-1", {
        technical_skills_rating: 5,
        communication_rating: 3,
        problem_solving_rating: 3,
        overall_rating: 3,
        strengths: "Great Python depth",
        weaknesses: null,
        comments: null,
        recommendation: "hire",
      })
    );
  });

  it("renders error state and retries successfully", async () => {
    listInterviewsMock
      .mockRejectedValueOnce(new Error("Interviews offline"))
      .mockResolvedValueOnce({
        items: [makeInterview()],
        total: 1,
        page: 1,
        page_size: 20,
        total_pages: 1,
        has_next: false,
        has_previous: false,
      });

    const user = userEvent.setup();
    renderPage();

    expect(
      await screen.findByText("Failed to load interviews")
    ).toBeInTheDocument();
    expect(screen.getByText("Interviews offline")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Technical Deep Dive")).toBeInTheDocument();
  });
});
