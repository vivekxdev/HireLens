import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import JobMatchesPage from "@/app/(app)/jobs/[jobId]/matches/page";
import { ToastProvider } from "@/components/ui/toast";
import { ApiError } from "@/lib/api/errors";
import { matchesApi, workflowApi } from "@/lib/api/services";
import {
  makeMatch,
  makeMatchList,
  makeSignalBreakdown,
} from "@/test/jobs-fixtures";

let currentJobId = "job-1";

vi.mock("next/navigation", () => ({
  useParams: () => ({ jobId: currentJobId }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: () => ({
    user: {
      id: "user-1",
      org_id: "org-1",
      email: "recruiter@acme.example.com",
      role: "recruiter",
      created_at: "2026-12-01T00:00:00Z",
    },
  }),
}));

vi.mock("@/lib/api/services", () => ({
  matchesApi: {
    listForJob: vi.fn(),
  },
  workflowApi: {
    getHistory: vi.fn(),
    listShortlist: vi.fn(),
    addToShortlist: vi.fn(),
    removeFromShortlist: vi.fn(),
    updateStatus: vi.fn(),
    recordDecision: vi.fn(),
  },
}));

const listForJobMock = vi.mocked(matchesApi.listForJob);
const getHistoryMock = vi.mocked(workflowApi.getHistory);
const listShortlistMock = vi.mocked(workflowApi.listShortlist);

function renderPage() {
  return render(
    <ToastProvider>
      <JobMatchesPage />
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

describe("JobMatchesPage", () => {
  beforeEach(() => {
    currentJobId = "job-1";
    listForJobMock.mockReset();
    getHistoryMock.mockReset();
    listShortlistMock.mockReset();
    getHistoryMock.mockResolvedValue({
      job_id: "job-1",
      candidate_id: "candidate-1",
      items: [],
      total: 0,
    });
    listShortlistMock.mockResolvedValue({
      job_id: "job-1",
      items: [],
      total: 0,
      page: 1,
      page_size: 20,
      total_pages: 0,
      has_next: false,
      has_previous: false,
    });
  });

  it("shows loading then renders configured weights, ranked matches, scores, statuses, links, and skill evidence", async () => {
    const pending = deferred<ReturnType<typeof makeMatchList>>();
    listForJobMock.mockReturnValueOnce(pending.promise);
    const response = makeMatchList([
      makeMatch({
        signals: makeSignalBreakdown(),
        missing_or_insufficient_evidence: [
          "PostgreSQL was matched via inferred evidence only.",
        ],
      }),
      makeMatch({
        candidate_id: "candidate-2",
        full_name: null,
        email: null,
        match_status: "extraction_pending",
        overall_score: null,
        matched_required_skills: [],
        missing_required_skills: [],
        matched_preferred_skills: [],
        required_skill_coverage: null,
        evidence_completeness: null,
        signals: null,
        resume_id: null,
        extraction_id: null,
        missing_or_insufficient_evidence: [
          "The candidate's latest extraction attempt is pending.",
        ],
      }),
    ]);
    renderPage();

    expect(screen.getByRole("status")).toHaveTextContent(
      "Loading matched candidates..."
    );
    pending.resolve(response);

    expect(
      await screen.findByRole("heading", { name: "Matched candidates" })
    ).toBeInTheDocument();
    expect(screen.getByText(/Decision support only/i)).toBeInTheDocument();

    // Server-configured weights rendered as integer percentages
    expect(screen.getByText("Configured matching weights")).toBeInTheDocument();
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getByText("30%")).toBeInTheDocument();
    expect(screen.getByText("15%")).toBeInTheDocument();
    expect(screen.getByText("10%")).toBeInTheDocument();
    expect(screen.getByText("5%")).toBeInTheDocument();

    expect(listForJobMock).toHaveBeenCalledWith(
      "job-1",
      {
        page: 1,
        page_size: 20,
        min_score: undefined,
        sort_by: "score",
        sort_order: "desc",
      },
      expect.anything()
    );

    // Scored candidate details
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getAllByText("Matched").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("87.53%")).toBeInTheDocument();
    expect(screen.getByText("Required coverage: 100%")).toBeInTheDocument();
    expect(screen.getByText("Evidence completeness: 90%")).toBeInTheDocument();
    expect(screen.getByText("Python")).toBeInTheDocument();
    expect(screen.getByText("PostgreSQL")).toBeInTheDocument();
    expect(screen.getByText("FastAPI")).toBeInTheDocument();
    expect(screen.getAllByText("1 evidence note")).toHaveLength(2);
    const profileLinks = screen.getAllByRole("link", { name: /Profile/i });
    expect(profileLinks).toHaveLength(2);
    expect(profileLinks[0]).toHaveAttribute("href", "/candidates/candidate-1");
    expect(profileLinks[1]).toHaveAttribute("href", "/candidates/candidate-2");
    expect(screen.getByRole("link", { name: /Resume/i })).toHaveAttribute(
      "href",
      "/resumes/resume-1"
    );

    // Unscored candidate shows unavailable labels instead of zero
    expect(screen.getByText("Unnamed candidate")).toBeInTheDocument();
    expect(screen.getByText("Email not extracted")).toBeInTheDocument();
    expect(
      screen.getAllByText("Extraction pending").length
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("No score")).toBeInTheDocument();
    expect(
      screen.getByText("Required coverage: Not available")
    ).toBeInTheDocument();
    expect(
      screen.getByText("The candidate's latest extraction attempt is pending.")
    ).toBeInTheDocument();
  });

  it("opens explanation dialog distinguishing raw score, applied weight, contribution, and direct vs inferred evidence", async () => {
    listForJobMock.mockResolvedValueOnce(
      makeMatchList([
        makeMatch({
          overall_score: 100,
          signals: makeSignalBreakdown(),
          missing_or_insufficient_evidence: [
            "PostgreSQL was matched via inferred evidence only.",
          ],
        }),
      ])
    );
    const user = userEvent.setup();
    renderPage();

    const explainBtn = await screen.findByRole("button", {
      name: /View explanation/i,
    });
    await user.click(explainBtn);

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Signal score breakdown")
    ).toBeInTheDocument();
    expect(within(dialog).getByText("42.11 pts")).toBeInTheDocument();
    expect(within(dialog).getByText("31.58 pts")).toBeInTheDocument();
    expect(within(dialog).getByText("15.79 pts")).toBeInTheDocument();
    expect(within(dialog).getByText("10.53 pts")).toBeInTheDocument();
    expect(within(dialog).getByText("0% (not applied)")).toBeInTheDocument();
    expect(
      within(dialog).getAllByText("No certification requirement configured")
        .length
    ).toBeGreaterThanOrEqual(1);
    expect(
      within(dialog).getAllByText("Direct match").length
    ).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByText("Inferred match")).toBeInTheDocument();
    expect(
      within(dialog).getByText(/PostgreSQL was matched via inferred evidence only/i)
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: /Candidate profile/i })
    ).toHaveAttribute("href", "/candidates/candidate-1");
    expect(
      within(dialog).getByRole("link", { name: /View resume/i })
    ).toHaveAttribute("href", "/resumes/resume-1");
  });

  it("supports server min_score filtering with validation and server sort options", async () => {
    listForJobMock
      .mockResolvedValueOnce(makeMatchList([makeMatch()]))
      .mockResolvedValueOnce(makeMatchList([makeMatch()]))
      .mockResolvedValueOnce(makeMatchList([makeMatch()]));
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Ada Lovelace");

    // Invalid min_score rejected client-side
    const minScoreInput = screen.getByLabelText(/Minimum score/i);
    await user.type(minScoreInput, "150");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(
      screen.getByText("Enter a number between 0 and 100.")
    ).toBeInTheDocument();
    expect(listForJobMock).toHaveBeenCalledTimes(1);

    // Valid min_score queries server
    await user.clear(minScoreInput);
    await user.type(minScoreInput, "60");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() =>
      expect(listForJobMock).toHaveBeenLastCalledWith(
        "job-1",
        expect.objectContaining({ page: 1, min_score: 60 }),
        expect.anything()
      )
    );
    expect(screen.getByText("Min score ≥ 60%")).toBeInTheDocument();

    // Server sort change queries server
    await user.selectOptions(
      screen.getByLabelText(/Sort results/i),
      "created_at:asc"
    );
    await waitFor(() =>
      expect(listForJobMock).toHaveBeenLastCalledWith(
        "job-1",
        expect.objectContaining({
          page: 1,
          sort_by: "created_at",
          sort_order: "asc",
        }),
        expect.anything()
      )
    );
  });

  it("clearly scopes match status filtering to the current page only", async () => {
    listForJobMock.mockResolvedValueOnce(
      makeMatchList([
        makeMatch({ candidate_id: "c1", full_name: "Ada Lovelace", match_status: "matched" }),
        makeMatch({
          candidate_id: "c2",
          full_name: "Grace Hopper",
          match_status: "extraction_failed",
          overall_score: null,
          signals: null,
        }),
      ])
    );
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Ada Lovelace");
    expect(screen.getByText(/\(current page only\)/i)).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText(/Match status/i),
      "extraction_failed"
    );

    expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();
    expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
    expect(
      screen.getByText("Showing 1 of 2 on this page")
    ).toBeInTheDocument();
  });

  it("compares 2 selected candidates side by side using loaded matching data", async () => {
    listForJobMock.mockResolvedValueOnce(
      makeMatchList([
        makeMatch({
          candidate_id: "c1",
          full_name: "Ada Lovelace",
          overall_score: 87.53,
          signals: makeSignalBreakdown(),
        }),
        makeMatch({
          candidate_id: "c2",
          full_name: "Grace Hopper",
          email: "grace@example.com",
          overall_score: null,
          match_status: "no_extraction",
          required_skill_coverage: null,
          evidence_completeness: null,
          signals: null,
          resume_id: "resume-2",
        }),
        makeMatch({
          candidate_id: "c3",
          full_name: "Alan Turing",
          overall_score: 72,
          signals: makeSignalBreakdown(),
        }),
        makeMatch({
          candidate_id: "c4",
          full_name: "Katherine Johnson",
          overall_score: 91,
          signals: makeSignalBreakdown(),
        }),
      ])
    );
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Ada Lovelace");

    await user.click(
      screen.getByRole("checkbox", { name: "Select Ada Lovelace for comparison" })
    );
    expect(
      screen.getByText(/select at least 2 candidates on this page/i)
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("checkbox", { name: "Select Grace Hopper for comparison" })
    );
    await user.click(
      screen.getByRole("checkbox", { name: "Select Alan Turing for comparison" })
    );
    // Max 3 enforced
    expect(
      screen.getByRole("checkbox", {
        name: "Select Katherine Johnson for comparison",
      })
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Compare (3)" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Compare candidates (3)" })
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Ada Lovelace")).toBeInTheDocument();
    expect(within(dialog).getByText("Grace Hopper")).toBeInTheDocument();
    expect(within(dialog).getByText("Alan Turing")).toBeInTheDocument();
    // No extra API requests for comparison
    expect(listForJobMock).toHaveBeenCalledTimes(1);
    // Unavailable candidate values never shown as zero
    expect(
      within(dialog).getAllByText("Not available").length
    ).toBeGreaterThan(0);

    // Removing a candidate updates comparison
    await user.click(
      within(dialog).getByRole("button", {
        name: "Remove Alan Turing from comparison",
      })
    );
    expect(
      within(dialog).getByRole("heading", { name: "Compare candidates (2)" })
    ).toBeInTheDocument();
  });

  it("paginates through matched candidates and clears comparison selection", async () => {
    listForJobMock
      .mockResolvedValueOnce(
        makeMatchList([makeMatch()], {
          total: 25,
          page: 1,
          page_size: 20,
          total_pages: 2,
          has_next: true,
          has_previous: false,
        })
      )
      .mockResolvedValueOnce(
        makeMatchList(
          [makeMatch({ candidate_id: "candidate-25", full_name: "Grace Hopper" })],
          {
            total: 25,
            page: 2,
            page_size: 20,
            total_pages: 2,
            has_next: false,
            has_previous: true,
          }
        )
      );
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Showing 1–20 of 25 candidates");
    await user.click(
      screen.getByRole("checkbox", { name: "Select Ada Lovelace for comparison" })
    );
    await user.click(screen.getByRole("button", { name: "Next page" }));

    await waitFor(() =>
      expect(listForJobMock).toHaveBeenLastCalledWith(
        "job-1",
        expect.objectContaining({ page: 2 }),
        expect.anything()
      )
    );
    expect(await screen.findByText("Grace Hopper")).toBeInTheDocument();
    expect(screen.getByText("Showing 21–25 of 25 candidates")).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Candidate comparison selection" })
    ).not.toBeInTheDocument();
  });

  it("renders empty, 404 not-found, and retryable error states cleanly", async () => {
    listForJobMock.mockResolvedValueOnce(
      makeMatchList([], {
        total: 0,
        page: 1,
        page_size: 20,
        total_pages: 0,
        has_next: false,
        has_previous: false,
      })
    );
    const { unmount } = renderPage();
    expect(
      await screen.findByText("No matched candidates yet")
    ).toBeInTheDocument();
    unmount();

    listForJobMock.mockRejectedValueOnce(new ApiError("Job not found", 404));
    const { unmount: unmount404 } = renderPage();
    expect(await screen.findByText("Job not found")).toBeInTheDocument();
    unmount404();

    listForJobMock
      .mockRejectedValueOnce(new Error("Matching offline"))
      .mockResolvedValueOnce(makeMatchList([makeMatch()]));
    const user = userEvent.setup();
    renderPage();
    expect(
      await screen.findByText("Failed to load matched candidates")
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
  });

  it("switches to the Shortlisted tab and loads workflowApi.listShortlist", async () => {
    listForJobMock.mockResolvedValueOnce(makeMatchList([makeMatch()]));
    listShortlistMock.mockResolvedValueOnce({
      job_id: "job-1",
      items: [
        {
          application_id: "app-1",
          candidate_id: "candidate-1",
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
    });
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Ada Lovelace");
    await user.click(screen.getByRole("tab", { name: "Shortlisted" }));

    await waitFor(() =>
      expect(listShortlistMock).toHaveBeenCalledWith(
        "job-1",
        { page: 1, page_size: 20 },
        expect.anything()
      )
    );
    expect(
      (await screen.findAllByText("Shortlisted")).length
    ).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText("1 shortlisted candidate (newest first).")
    ).toBeInTheDocument();
  });
});
