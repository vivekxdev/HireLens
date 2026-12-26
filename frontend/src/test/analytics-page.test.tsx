import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AnalyticsPage from "@/app/(app)/analytics/page";
import { analyticsApi } from "@/lib/api/services";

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
  analyticsApi: {
    overview: vi.fn(),
    hiringFunnel: vi.fn(),
    jobs: vi.fn(),
    interviews: vi.fn(),
    trends: vi.fn(),
  },
}));

const overviewMock = vi.mocked(analyticsApi.overview);
const funnelMock = vi.mocked(analyticsApi.hiringFunnel);
const jobsMock = vi.mocked(analyticsApi.jobs);
const interviewsMock = vi.mocked(analyticsApi.interviews);
const trendsMock = vi.mocked(analyticsApi.trends);

function seedResponses() {
  overviewMock.mockResolvedValue({
    date_range: { date_from: null, date_to: null },
    total_jobs: 3,
    active_jobs: 2,
    closed_jobs: 1,
    total_candidates: 12,
    total_resumes: 15,
    total_interviews: 6,
    completed_interviews: 4,
    hired_candidates: 2,
    avg_time_to_hire_days: 14.5,
    time_to_hire_sample_size: 2,
    methodology_note: "Soft-archived jobs are excluded.",
  });
  funnelMock.mockResolvedValue({
    date_range: { date_from: null, date_to: null },
    entered_workflow: 12,
    methodology_note: "Distinct pairs across non-archived jobs.",
    stages: [
      {
        stage: "entered_workflow",
        label: "Entered workflow",
        count: 12,
        current_count: 5,
        conversion_from_entered_pct: 100,
        conversion_from_previous_pct: null,
      },
      {
        stage: "shortlisted",
        label: "Shortlisted",
        count: 6,
        current_count: 3,
        conversion_from_entered_pct: 50,
        conversion_from_previous_pct: 50,
      },
      {
        stage: "hired",
        label: "Hired",
        count: 2,
        current_count: 2,
        conversion_from_entered_pct: 16.7,
        conversion_from_previous_pct: 33.3,
      },
    ],
  });
  interviewsMock.mockResolvedValue({
    date_range: { date_from: null, date_to: null },
    total_interviews: 6,
    scheduled_count: 2,
    completed_count: 4,
    cancelled_count: 0,
    no_show_count: 0,
    completion_rate_pct: 100,
    by_round: [{ key: "technical", count: 4 }],
    by_type: [{ key: "video", count: 6 }],
    feedback_count: 3,
    recommendations: [{ key: "hire", count: 3 }],
    averages: {
      technical_skills: 4.5,
      communication: 4.0,
      problem_solving: 4.2,
      overall: 4.3,
    },
  });
  trendsMock.mockResolvedValue({
    date_range: { date_from: null, date_to: null },
    granularity: "week",
    candidates: [{ period: "2026-12-14", count: 12 }],
    interviews: [{ period: "2026-12-14", count: 6 }],
    hires: [{ period: "2026-12-14", count: 2 }],
  });
  jobsMock.mockResolvedValue({
    date_range: { date_from: null, date_to: null },
    items: [
      {
        job_id: "job-1",
        title: "Senior Backend Engineer",
        department: "Engineering",
        status: "open",
        created_at: "2026-12-10T00:00:00Z",
        candidates_count: 10,
        shortlisted_count: 5,
        interviewed_count: 4,
        hired_count: 2,
        rejected_count: 1,
        shortlist_rate_pct: 50,
        hire_rate_pct: 20,
        interview_to_hire_pct: 50,
      },
    ],
    total: 1,
    page: 1,
    page_size: 10,
    total_pages: 1,
    has_next: false,
    has_previous: false,
  });
}

describe("AnalyticsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders real overview KPIs, funnel, interview analytics, trends, and job table", async () => {
    seedResponses();
    render(<AnalyticsPage />);

    expect(await screen.findByText("14.5d")).toBeInTheDocument();
    expect(screen.getByText("2 active · 1 closed")).toBeInTheDocument();
    expect(screen.getByText("Entered workflow")).toBeInTheDocument();
    expect(screen.getByText("100.0% completion")).toBeInTheDocument();
    expect(screen.getByText("Hire: 3")).toBeInTheDocument();
    expect(screen.getAllByText("2026-12-14").length).toBeGreaterThanOrEqual(2);

    const table = screen.getByRole("table", { name: "Job performance table" });
    expect(
      within(table).getByRole("link", { name: "Senior Backend Engineer" })
    ).toHaveAttribute("href", "/jobs/job-1");
    expect(within(table).getByText("20.0%")).toBeInTheDocument();

    const trendsChart = screen.getByRole("img", {
      name: /recruitment trends bar chart/i,
    });
    expect(trendsChart).toHaveAttribute(
      "aria-describedby",
      "recruitment-trends-summary"
    );
    expect(
      screen.getByRole("table", { name: "Recruitment trends data summary" })
    ).toBeInTheDocument();
  });

  it("supports date-range presets and trend granularity switching", async () => {
    seedResponses();
    const user = userEvent.setup();
    render(<AnalyticsPage />);

    expect(await screen.findByText("14.5d")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Last 30 days" }));
    await waitFor(() =>
      expect(overviewMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ date_from: expect.any(String) }),
        expect.any(AbortSignal)
      )
    );

    await user.click(screen.getByRole("button", { name: "Month" }));
    await waitFor(() =>
      expect(trendsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ granularity: "month" }),
        expect.any(AbortSignal)
      )
    );
  });

  it("handles partial widget failures independently with retry", async () => {
    seedResponses();
    funnelMock.mockRejectedValueOnce(new Error("Funnel offline"));

    render(<AnalyticsPage />);

    expect(await screen.findByText("14.5d")).toBeInTheDocument();
    expect(
      await screen.findByText("Could not load hiring funnel")
    ).toBeInTheDocument();
    expect(screen.getByText("Funnel offline")).toBeInTheDocument();
  });

  it("shows honest empty states for zero data", async () => {
    overviewMock.mockResolvedValue({
      date_range: { date_from: null, date_to: null },
      total_jobs: 0,
      active_jobs: 0,
      closed_jobs: 0,
      total_candidates: 0,
      total_resumes: 0,
      total_interviews: 0,
      completed_interviews: 0,
      hired_candidates: 0,
      avg_time_to_hire_days: null,
      time_to_hire_sample_size: 0,
      methodology_note: "Empty org.",
    });
    funnelMock.mockResolvedValue({
      date_range: { date_from: null, date_to: null },
      entered_workflow: 0,
      stages: [],
      methodology_note: "Empty.",
    });
    interviewsMock.mockResolvedValue({
      date_range: { date_from: null, date_to: null },
      total_interviews: 0,
      scheduled_count: 0,
      completed_count: 0,
      cancelled_count: 0,
      no_show_count: 0,
      completion_rate_pct: null,
      by_round: [],
      by_type: [],
      feedback_count: 0,
      recommendations: [],
      averages: {
        technical_skills: null,
        communication: null,
        problem_solving: null,
        overall: null,
      },
    });
    trendsMock.mockResolvedValue({
      date_range: { date_from: null, date_to: null },
      granularity: "week",
      candidates: [],
      interviews: [],
      hires: [],
    });
    jobsMock.mockResolvedValue({
      date_range: { date_from: null, date_to: null },
      items: [],
      total: 0,
      page: 1,
      page_size: 10,
      total_pages: 0,
      has_next: false,
      has_previous: false,
    });

    render(<AnalyticsPage />);

    expect(await screen.findByText("N/A")).toBeInTheDocument();
    expect(screen.getByText("No hire records yet")).toBeInTheDocument();
    expect(
      screen.getByText(/No candidates have entered the recruitment workflow/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText("No interviews recorded in this date range.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("No trend activity recorded in the selected date range.")
    ).toBeInTheDocument();
    expect(screen.getByText("No jobs found")).toBeInTheDocument();
  });
});
