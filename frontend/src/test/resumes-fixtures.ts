import type {
  CandidateDetail,
  CandidateListResponse,
  CandidateSummary,
  ResumeDetail,
  ResumeExtractionRead,
  ResumeProfile,
  ResumeRead,
  UploadBatchRead,
} from "@/lib/types/api";

export function makeResume(overrides: Partial<ResumeRead> = {}): ResumeRead {
  return {
    id: "resume-1",
    org_id: "org-1",
    job_id: "job-1",
    candidate_id: "candidate-1",
    upload_batch_id: "batch-1",
    original_filename: "ada-lovelace-resume.pdf",
    file_size: 284123,
    mime_type: "application/pdf",
    sha256_hash: "a".repeat(64),
    processing_status: "completed",
    extraction_error: null,
    page_count: 2,
    processing_started_at: "2026-12-20T10:01:00Z",
    processed_at: "2026-12-20T10:02:00Z",
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-20T10:03:00Z",
    ...overrides,
  };
}

export function makeResumeDetail(
  overrides: Partial<ResumeDetail> = {}
): ResumeDetail {
  return {
    ...makeResume(),
    extracted_text:
      "Ada Lovelace\nSenior Backend Engineer\nSkills: Python, PostgreSQL, FastAPI",
    ...overrides,
  };
}

export function makeResumeProfile(
  overrides: Partial<ResumeProfile> = {}
): ResumeProfile {
  return {
    professional_summary: {
      summary:
        "Backend engineer focused on reliable APIs and data-intensive services.",
      primary_technical_domain: "Backend Engineering",
      career_highlights: ["Modernized a high-volume payments API"],
      evidence: [],
    },
    skills: [
      {
        name: "Python",
        category: "Language",
        evidence: "Python",
        proficiency: "advanced",
      },
      {
        name: "PostgreSQL",
        category: "Database",
        evidence: null,
        proficiency: null,
      },
      {
        name: "FastAPI",
        category: "Framework",
        evidence: null,
        proficiency: null,
      },
    ],
    work_experience: [
      {
        company_name: "Analytical Engines",
        job_title: "Senior Backend Engineer",
        employment_type: "full_time",
        start_date: "2021",
        end_date: "Present",
        responsibilities: ["Designed and shipped public REST APIs"],
        achievements: ["Reduced p95 latency by 30%"],
        technologies: ["Python", "PostgreSQL"],
        evidence: [],
      },
    ],
    education: [
      {
        institution: "University of London",
        degree: "Bachelor of Science",
        field_of_study: "Computer Science",
        graduation_year: "2018",
        relevant_information: ["Distributed systems coursework"],
        evidence: [],
      },
    ],
    projects: [
      {
        name: "Open Scheduler",
        description: "A small distributed job scheduler.",
        technologies: ["Python", "Redis"],
        contributions: ["Built worker lease handling"],
        achievements: [],
        evidence: [],
      },
    ],
    certifications: [
      {
        name: "AWS Certified Developer",
        issuer: "Amazon Web Services",
        issue_date: "2023",
        evidence: [],
      },
    ],
    achievements: [
      {
        description: "Reduced p95 latency by 30%",
        achievement_type: "measurable_result",
        evidence: [],
      },
    ],
    additional_information: {
      tools: ["Git"],
      frameworks: ["FastAPI"],
      platforms: ["AWS"],
      languages: ["English"],
      other: [],
    },
    ...overrides,
  };
}

export function makeResumeExtraction(
  overrides: Partial<ResumeExtractionRead> = {}
): ResumeExtractionRead {
  return {
    resume_id: "resume-1",
    extraction_status: "completed",
    structured_profile: makeResumeProfile(),
    model_name: "gpt-4o-mini",
    prompt_version: "resume-extraction-v1",
    input_tokens: 1200,
    output_tokens: 800,
    total_tokens: 2000,
    estimated_cost: "0.001380",
    processing_duration_ms: 2450,
    attempt_number: 1,
    error_category: null,
    processing_timestamp: "2026-12-20T10:04:00Z",
    created_at: "2026-12-20T10:03:00Z",
    updated_at: "2026-12-20T10:04:00Z",
    ...overrides,
  };
}

export function makeUploadBatch(
  overrides: Partial<UploadBatchRead> = {}
): UploadBatchRead {
  return {
    id: "batch-1",
    org_id: "org-1",
    job_id: "job-1",
    uploaded_by_user_id: "user-1",
    total_files: 1,
    accepted_files: 1,
    rejected_files: 0,
    completed_files: 1,
    failed_files: 0,
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-20T10:02:00Z",
    ...overrides,
  };
}

export function makeCandidateSummary(
  overrides: Partial<CandidateSummary> = {}
): CandidateSummary {
  return {
    id: "candidate-1",
    org_id: "org-1",
    full_name: "Ada Lovelace",
    email: "ada@example.com",
    resume_count: 1,
    latest_resume: {
      id: "resume-1",
      job_id: "job-1",
      job_title: "Senior Backend Engineer",
      processing_status: "completed",
      uploaded_at: "2026-12-20T10:00:00Z",
      processed_at: "2026-12-20T10:02:00Z",
    },
    extraction_status: "completed",
    skills: ["Python", "PostgreSQL", "FastAPI"],
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-20T10:04:00Z",
    ...overrides,
  };
}

export function makeCandidateList(
  items: CandidateSummary[] = [makeCandidateSummary()],
  overrides: Partial<CandidateListResponse> = {}
): CandidateListResponse {
  const page = overrides.page ?? 1;
  const pageSize = overrides.page_size ?? 20;
  const total = overrides.total ?? items.length;
  const totalPages =
    overrides.total_pages ?? Math.max(1, Math.ceil(total / pageSize));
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

export function makeCandidateDetail(
  overrides: Partial<CandidateDetail> = {}
): CandidateDetail {
  const resume = makeResume();
  const profile = makeResumeProfile();
  return {
    id: "candidate-1",
    org_id: "org-1",
    full_name: "Ada Lovelace",
    email: "ada@example.com",
    phone: "+1 555 0100",
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-20T10:04:00Z",
    resume_count: 1,
    extraction_status: "completed",
    skills: ["Python", "PostgreSQL", "FastAPI"],
    extracted_profile: profile,
    jobs: [
      {
        id: "job-1",
        title: "Senior Backend Engineer",
        department: "Engineering",
        status: "open",
        archived_at: null,
        resume_count: 1,
      },
    ],
    resumes: [
      {
        id: resume.id,
        job_id: resume.job_id,
        job_title: "Senior Backend Engineer",
        original_filename: resume.original_filename,
        file_size: resume.file_size,
        mime_type: resume.mime_type,
        page_count: resume.page_count,
        processing_status: resume.processing_status,
        processing_started_at: resume.processing_started_at,
        processed_at: resume.processed_at,
        uploaded_at: resume.created_at,
        updated_at: resume.updated_at,
        extraction: {
          extraction_status: "completed",
          attempt_number: 1,
          error_category: null,
          created_at: "2026-12-20T10:03:00Z",
          updated_at: "2026-12-20T10:04:00Z",
          structured_profile: profile,
        },
      },
    ],
    ...overrides,
  };
}
