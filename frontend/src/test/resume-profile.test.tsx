import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ResumeProfileView } from "@/components/resumes/resume-profile";
import { makeResumeProfile } from "@/test/resumes-fixtures";

function emptyProfile() {
  return makeResumeProfile({
    professional_summary: {
      summary: "",
      primary_technical_domain: "",
      career_highlights: [],
      evidence: [],
    },
    skills: [],
    work_experience: [],
    education: [],
    projects: [],
    certifications: [],
    achievements: [],
    additional_information: {
      tools: [],
      frameworks: [],
      platforms: [],
      languages: [],
      other: [],
    },
  });
}

describe("ResumeProfileView", () => {
  it("shows empty messages for required resume profile sections", () => {
    render(<ResumeProfileView profile={emptyProfile()} />);

    expect(screen.getByText("Professional summary")).toBeInTheDocument();
    expect(
      screen.getByText("No professional summary extracted.")
    ).toBeInTheDocument();
    expect(screen.getByText("Skills")).toBeInTheDocument();
    expect(screen.getByText("No skills extracted.")).toBeInTheDocument();
    expect(screen.getByText("Work experience")).toBeInTheDocument();
    expect(
      screen.getByText("No work experience extracted.")
    ).toBeInTheDocument();
    expect(screen.getByText("Education")).toBeInTheDocument();
    expect(screen.getByText("No education extracted.")).toBeInTheDocument();
    expect(screen.getByText("Certifications")).toBeInTheDocument();
    expect(
      screen.getByText("No certifications extracted.")
    ).toBeInTheDocument();
    expect(screen.queryByText("Projects")).not.toBeInTheDocument();
    expect(screen.queryByText("Achievements")).not.toBeInTheDocument();
    expect(screen.queryByText("Additional information")).not.toBeInTheDocument();
  });

  it("omits optional sections when no optional profile data exists", () => {
    const profile = makeResumeProfile({
      projects: [],
      achievements: [],
      additional_information: {
        tools: [],
        frameworks: [],
        platforms: [],
        languages: [],
        other: [],
      },
    });
    render(<ResumeProfileView profile={profile} />);

    expect(screen.getByText("Professional summary")).toBeInTheDocument();
    expect(screen.getAllByText("Python").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Work experience")).toBeInTheDocument();
    expect(screen.queryByText("Projects")).not.toBeInTheDocument();
    expect(screen.queryByText("Achievements")).not.toBeInTheDocument();
    expect(screen.queryByText("Additional information")).not.toBeInTheDocument();
  });
});
