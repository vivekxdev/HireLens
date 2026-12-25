import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardPage from "@/app/(app)/dashboard/page";
import { candidatesApi, jobsApi } from "@/lib/api/services";
import { makeJob, makeJobList } from "@/test/jobs-fixtures";
import {
  makeCandidateList,
  makeCandidateSummary,
} from "@/test/resumes-fixtures";

let mockUser = {
  id: "user-1",
  org_id: "org-1",
  email: "jane.recruiter@acme.example.com",
  first_name: "Jane" as string | null | undefined,
  role: "admin",
  created_at: "2026-12-01T00:00:00Z",
};

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    user: mockUser,
  }),
}));

vi.mock("@/lib/api/services", () => ({
  jobsApi: {
    list: vi.fn(),
  },
  candidatesApi: {
    list: vi.fn(),
  },
}));

const jobsListMock = vi.mocked(jobsApi.list);
const candidatesListMock = vi.mocked(candidatesApi.list);

function mockDefaultSuccess() {
  jobsListMock.mockImplementation(async (params) => {
    if (params?.status === "open") {
      return makeJobList([], { total: 4, total_pages: 1, has_next: false });
    }
    if (params?.status === "closed") {
      return makeJobList([], { total: 2, total_pages: 1, has_next: false });
    }
    return makeJobList(
      [
        makeJob({ id: "job-1", title: "Senior Backend Engineer", status: "open" }),
        makeJob({
          id: "job-2",
          title: "Staff Platform Engineer",
          status: "closed",
        }),
      ],
      { total: 6, total_pages: 1, has_next: false }
    );
  });

  candidatesListMock.mockImplementation(async (params) => {
    switch (params?.extraction_status) {
      case "completed":
        return makeCandidateList([], { total: 7 });
      case "pending":
        return makeCandidateList([], { total: 1 });
      case "processing":
        return makeCandidateList([], { total: 1 });
      case "failed":
        return makeCandidateList([], { total: 1 });
      case "not_started":
        return makeCandidateList([], { total: 2 });
      default:
        return makeCandidateList(
          [
            makeCandidateSummary({
              id: "cand-1",
              full_name: "Ada Lovelace",
              email: "ada@example.com",
              skills: ["Python", "PostgreSQL", "FastAPI", "Docker"],
              extraction_status: "completed",
            }),
            makeCandidateSummary({
              id: "cand-2",
              full_name: null,
              email: null,
              skills: [],
              extraction_status: "pending",
            }),
          ],
          { total: 12 }
        );
    }
  });
}

describe("DashboardPage", () => {
  beforeEach(() => {
    mockUser = {
      id: "user-1",
      org_id: "org-1",
      email: "jane.recruiter@acme.example.com",
      first_name: "Jane",
      role: "admin",
      created_at: "2026-12-01T00:00:00Z",
    };
    jobsListMock.mockReset();
    candidatesListMock.mockReset();
  });

  it("renders personalized greeting, real org-wide KPIs, breakdown, recent jobs, recent candidates, and honest unavailable notes", async () => {
    mockDefaultSuccess();
    render(<DashboardPage />);

    expect(
      await screen.findByRole("heading", { name: "Welcome, Jane" })
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/jane\.recruiter@acme\.example\.com/i)
    ).not.toBeInTheDocument();

    const metrics = screen.getByRole("region", { name: "Workspace metrics" });
    await waitFor(() => {
      expect(within(metrics).getByText("4")).toBeInTheDocument();
      expect(within(metrics).getByText("2")).toBeInTheDocument();
      expect(within(metrics).getByText("12")).toBeInTheDocument();
      expect(within(metrics).getByText("7")).toBeInTheDocument();
    });

    // Recent jobs link to job details
    const jobLinks = screen.getAllByRole("link", {
      name: /Senior Backend Engineer/i,
    });
    expect(jobLinks[0]).toHaveAttribute("href", "/jobs/job-1");
    expect(
      screen.getByRole("link", { name: /Staff Platform Engineer/i })
    ).toHaveAttribute("href", "/jobs/job-2");
    expect(screen.getByRole("link", { name: /View all jobs/i })).toHaveAttribute(
      "href",
      "/jobs?status=open"
    );

    // Recent candidates link to profiles and handle missing fields honestly
    expect(
      screen.getByRole("link", { name: /Ada Lovelace/i })
    ).toHaveAttribute("href", "/candidates/cand-1");
    expect(screen.getByText("Python")).toBeInTheDocument();
    expect(screen.getByText("+1")).toBeInTheDocument();
    expect(screen.getByText("Unnamed candidate")).toBeInTheDocument();
    expect(screen.getByText(/Email not extracted/i)).toBeInTheDocument();

    // Quick actions navigate to real routes
    expect(
      screen.getAllByRole("link", { name: /Create Job/i })[0]
    ).toHaveAttribute("href", "/jobs/new");
    expect(
      screen.getByRole("link", { name: /View Shortlists/i })
    ).toHaveAttribute("href", "/shortlists");

    // Honest unavailable notices (no fabricated shortlist/hired totals or activity feed)
    expect(
      screen.getByText(/Org-wide shortlist & hired totals unavailable/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/does not|rather than an organization-wide feed/i)
    ).toBeInTheDocument();
  });

  it("handles partial API failure without breaking healthy widgets or showing failures as zero", async () => {
    jobsListMock.mockRejectedValue(new Error("Jobs service down"));
    candidatesListMock.mockImplementation(async (params) => {
      if (params?.extraction_status === "completed") {
        return makeCandidateList([], { total: 5 });
      }
      if (params?.extraction_status) {
        return makeCandidateList([], { total: 0 });
      }
      return makeCandidateList(
        [makeCandidateSummary({ id: "cand-1", full_name: "Ada Lovelace" })],
        { total: 5 }
      );
    });

    render(<DashboardPage />);

    // Jobs failed: shows Unavailable instead of 0 and shows targeted error state
    expect(
      await screen.findByText("Could not load recent jobs")
    ).toBeInTheDocument();
    const metrics = screen.getByRole("region", { name: "Workspace metrics" });
    expect(within(metrics).getAllByText("Unavailable")).toHaveLength(2);
    // Candidates succeeded independently
    expect(within(metrics).getAllByText("5")).toHaveLength(2);
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
  });

  it("retries failed jobs widget successfully", async () => {
    jobsListMock
      .mockRejectedValueOnce(new Error("Jobs offline"))
      .mockRejectedValueOnce(new Error("Jobs offline"))
      .mockRejectedValueOnce(new Error("Jobs offline"))
      .mockResolvedValue(
        makeJobList([makeJob({ id: "job-1", title: "ML Engineer" })], {
          total: 1,
        })
      );
    candidatesListMock.mockResolvedValue(makeCandidateList([], { total: 0 }));

    const user = userEvent.setup();
    render(<DashboardPage />);

    expect(
      await screen.findByText("Could not load recent jobs")
    ).toBeInTheDocument();
    const retryButtons = screen.getAllByRole("button", { name: "Try again" });
    await user.click(retryButtons[0]);

    expect(await screen.findByText("ML Engineer")).toBeInTheDocument();
  });

  it("renders clean empty states when organization has no jobs or candidates", async () => {
    jobsListMock.mockResolvedValue(
      makeJobList([], { total: 0, total_pages: 0, has_next: false })
    );
    candidatesListMock.mockResolvedValue(
      makeCandidateList([], { total: 0, total_pages: 0, has_next: false })
    );

    render(<DashboardPage />);

    expect(await screen.findByText("No jobs created yet")).toBeInTheDocument();
    expect(await screen.findByText("No candidates yet")).toBeInTheDocument();
  });

  it("falls back gracefully without email, undefined, or null when first_name is missing", async () => {
    mockUser = { ...mockUser, first_name: null };
    mockDefaultSuccess();
    render(<DashboardPage />);

    const heading = await screen.findByRole("heading", { name: "Welcome" });
    expect(heading).toBeInTheDocument();
    expect(heading.textContent).not.toMatch(/undefined|null|@/i);
    expect(screen.queryByText("Admin")).not.toBeInTheDocument();
  });
});
