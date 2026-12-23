import * as React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MatchScoreIndicator } from "@/components/matches/match-score-indicator";
import {
  CertificationsSummary,
  EducationSummary,
  ExperienceSummary,
} from "@/components/matches/signal-summaries";
import {
  ConfiguredWeightsCard,
  ScoreBreakdownPanel,
} from "@/components/matches/weights-summary";
import {
  formatAppliedWeight,
  formatCategoryScore,
  formatContribution,
  formatOptionalRatio,
  getCandidateProfileHref,
  getResumeHref,
} from "@/lib/matches/labels";
import { makeSignalBreakdown } from "@/test/jobs-fixtures";

describe("Phase 7 match helpers and components", () => {
  it("never conflates null/unavailable metrics with zero", () => {
    expect(formatCategoryScore(null)).toBe("Not evaluated");
    expect(formatCategoryScore(0)).toBe("0%");
    expect(formatContribution(null)).toBe("Not evaluated");
    expect(formatContribution(0)).toBe("0 pts");
    expect(formatOptionalRatio(null)).toBe("Not available");
    expect(formatOptionalRatio(0)).toBe("0%");
    expect(
      formatAppliedWeight({ status: "not_evaluated", applied_weight: 0 })
    ).toBe("0% (not applied)");
  });

  it("rejects unsafe entity ids when building links", () => {
    expect(getCandidateProfileHref("candidate-1")).toBe(
      "/candidates/candidate-1"
    );
    expect(getResumeHref("resume_abc")).toBe("/resumes/resume_abc");
    expect(getCandidateProfileHref("../evil")).toBeNull();
    expect(getResumeHref(null)).toBeNull();
  });

  it("renders MatchScoreIndicator cleanly for null and numeric scores", () => {
    const { rerender } = render(<MatchScoreIndicator score={null} />);
    expect(screen.getByText("No score")).toBeInTheDocument();

    rerender(<MatchScoreIndicator score={47.06} />);
    expect(screen.getByText("47.06%")).toBeInTheDocument();
  });

  it("renders ConfiguredWeightsCard and ScoreBreakdownPanel distinguishing raw score and contribution", () => {
    const signals = makeSignalBreakdown();
    render(
      <div>
        <ConfiguredWeightsCard
          weights={{
            required_skills: 40,
            relevant_experience: 30,
            preferred_skills: 15,
            education: 10,
            certifications: 5,
          }}
        />
        <ScoreBreakdownPanel signals={signals} overallScore={100} />
      </div>
    );

    expect(screen.getByText("42.11 pts")).toBeInTheDocument();
    expect(screen.getByText("42.11%")).toBeInTheDocument();
    expect(screen.getByText("No certification requirement configured")).toBeInTheDocument();
    expect(screen.getAllByText("Not evaluated").length).toBeGreaterThanOrEqual(2);
  });

  it("renders unavailable signal summaries without zeros", () => {
    render(
      <div>
        <ExperienceSummary signal={null} />
        <EducationSummary signal={null} />
        <CertificationsSummary signal={null} />
      </div>
    );
    expect(
      screen.getAllByText(
        "Detailed evidence is unavailable until this candidate has a scored extraction."
      )
    ).toHaveLength(3);
  });
});
