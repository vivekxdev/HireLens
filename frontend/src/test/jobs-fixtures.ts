import type {
  CandidateMatchRead,
  JobListResponse,
  JobMatchListResponse,
  JobRead,
  ResumeUploadResponse,
  SignalBreakdown,
} from "@/lib/types/api";

export function makeJob(overrides: Partial<JobRead> = {}): JobRead {
  return {
    id: "job-1",
    org_id: "org-1",
    created_by_user_id: "user-1",
    title: "Senior Backend Engineer",
    description:
      "Build and maintain the APIs that power our recruiting platform.\nCollaborate with product and design.",
    department: "Engineering",
    location: "Remote",
    employment_type: "full_time",
    experience_min: 5,
    experience_max: 8,
    education_min_level: "bachelor",
    required_certifications: ["AWS Certified Developer"],
    status: "open",
    is_anonymized: false,
    required_skills: [
      { name: "Python", category: "Backend", weight: 3 },
      { name: "PostgreSQL", category: "Database", weight: 2 },
    ],
    preferred_skills: [{ name: "FastAPI", category: "Backend", weight: 1 }],
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-10T15:30:00Z",
    ...overrides,
  };
}

export function makeJobList(
  items: JobRead[] = [makeJob()],
  overrides: Partial<JobListResponse> = {}
): JobListResponse {
  const page = overrides.page ?? 1;
  const pageSize = overrides.page_size ?? 20;
  const total = overrides.total ?? items.length;
  const totalPages = overrides.total_pages ?? Math.max(1, Math.ceil(total / pageSize));
  return {
    items,
    total,
    page,
    page_size: pageSize,
    total_pages: totalPages,
    has_next: overrides.has_next ?? page < totalPages,
    has_previous: overrides.has_previous ?? page > 1,
    ...overrides,
  };
}

export function makeMatch(
  overrides: Partial<CandidateMatchRead> = {}
): CandidateMatchRead {
  return {
    candidate_id: "candidate-1",
    full_name: "Ada Lovelace",
    email: "ada@example.com",
    match_status: "matched",
    overall_score: 87.53,
    matched_required_skills: ["Python", "PostgreSQL"],
    missing_required_skills: [],
    matched_preferred_skills: ["FastAPI"],
    required_skill_coverage: 1,
    evidence_completeness: 0.9,
    applied_weights: null,
    signals: null,
    missing_or_insufficient_evidence: [],
    resume_id: "resume-1",
    extraction_id: "extraction-1",
    ...overrides,
  };
}

export function makeSignalBreakdown(
  overrides: Partial<SignalBreakdown> = {}
): SignalBreakdown {
  return {
    required_skills: {
      status: "evaluated",
      reason_code: null,
      explanation: "Matched 2 of 2 required skills (5 of 5 requirement weight).",
      configured_weight: 40,
      applied_weight: 42.11,
      score: 1.0,
      contribution: 42.11,
      matched_skills: [
        {
          name: "Python",
          weight: 3,
          matched_as: "Python",
          evidence_type: "direct",
          evidence: [
            {
              evidence_type: "direct",
              source: "skills",
              location: "skills[0]",
              matched_text: "Python",
              context: null,
            },
          ],
        },
        {
          name: "PostgreSQL",
          weight: 2,
          matched_as: "Postgres",
          evidence_type: "inferred",
          evidence: [
            {
              evidence_type: "inferred",
              source: "work_experience",
              location: "work_experience[0].technologies",
              matched_text: "Postgres",
              context: "Backend Engineer at Analytical Engine Co",
            },
          ],
        },
      ],
      missing_skills: [],
      matched_weight: 5,
      total_weight: 5,
    },
    relevant_experience: {
      status: "evaluated",
      reason_code: null,
      explanation:
        "Documented experience is 6 years, within the posted range of 5–8 years.",
      configured_weight: 30,
      applied_weight: 31.58,
      score: 1.0,
      contribution: 31.58,
      required_min_years: 5,
      required_max_years: 8,
      candidate_experience_years: 6,
      dated_roles_used: 2,
      roles_total: 2,
      roles_without_usable_dates: 0,
      comparison: "within_range",
    },
    preferred_skills: {
      status: "evaluated",
      reason_code: null,
      explanation: "Matched 1 of 1 preferred skills (1 of 1 requirement weight).",
      configured_weight: 15,
      applied_weight: 15.79,
      score: 1.0,
      contribution: 15.79,
      matched_skills: [
        {
          name: "FastAPI",
          weight: 1,
          matched_as: "FastAPI",
          evidence_type: "direct",
          evidence: [
            {
              evidence_type: "direct",
              source: "skills",
              location: "skills[1]",
              matched_text: "FastAPI",
              context: null,
            },
          ],
        },
      ],
      missing_skills: [],
      matched_weight: 1,
      total_weight: 1,
    },
    education: {
      status: "evaluated",
      reason_code: null,
      explanation: "Candidate degree meets the bachelor requirement.",
      configured_weight: 10,
      applied_weight: 10.53,
      score: 1.0,
      contribution: 10.53,
      required_level: "bachelor",
      candidate_level: "master",
      candidate_degree: "MSc Computer Science",
      comparison: "exceeds_requirement",
    },
    certifications: {
      status: "not_evaluated",
      reason_code: "certification_requirement_unavailable",
      explanation:
        "The job posting has no structured certification requirement; this signal was not evaluated and its weight was redistributed.",
      configured_weight: 5,
      applied_weight: 0.0,
      score: null,
      contribution: null,
      matched_certifications: [],
      missing_certifications: [],
    },
    ...overrides,
  };
}

export function makeMatchList(
  items: CandidateMatchRead[] = [makeMatch()],
  overrides: Partial<JobMatchListResponse> = {}
): JobMatchListResponse {
  const page = overrides.page ?? 1;
  const pageSize = overrides.page_size ?? 20;
  const total = overrides.total ?? items.length;
  const totalPages = overrides.total_pages ?? Math.max(1, Math.ceil(total / pageSize));
  return {
    job: {
      id: "job-1",
      title: "Senior Backend Engineer",
      experience_min: 5,
      experience_max: 8,
    },
    configured_weights: {
      required_skills: 40,
      relevant_experience: 30,
      preferred_skills: 15,
      education: 10,
      certifications: 5,
    },
    items,
    total,
    page,
    page_size: pageSize,
    total_pages: totalPages,
    has_next: overrides.has_next ?? page < totalPages,
    has_previous: overrides.has_previous ?? page > 1,
    ...overrides,
  };
}

export function makeUploadResponse(
  overrides: Partial<ResumeUploadResponse> = {}
): ResumeUploadResponse {
  return {
    batch: {
      id: "batch-1",
      org_id: "org-1",
      job_id: "job-1",
      uploaded_by_user_id: "user-1",
      total_files: 2,
      accepted_files: 1,
      rejected_files: 1,
      completed_files: 0,
      failed_files: 0,
      created_at: "2026-12-20T10:00:00Z",
      updated_at: "2026-12-20T10:00:00Z",
    },
    results: [
      {
        filename: "ada.pdf",
        status: "accepted",
        resume_id: "resume-1",
        reason: null,
      },
      {
        filename: "ada-duplicate.pdf",
        status: "rejected",
        resume_id: null,
        reason: "Duplicate resume already uploaded",
      },
    ],
    ...overrides,
  };
}
