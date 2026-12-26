/**
 * Exact TypeScript mirrors of the verified HireLens FastAPI Pydantic schemas.
 * Do not add fields or enum values that are not returned/accepted by backend/app/schemas/*.py.
 */

export type UserRole = "admin" | "recruiter";

export interface HealthResponse {
  status: string;
}

/* Auth & Users (/auth/*, /users) */

export interface RegisterRequest {
  email: string;
  first_name?: string | null;
  password: string;
  organization_name: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface VerifyEmailRequest {
  email: string;
  code: string;
}

export interface ResendVerificationRequest {
  email: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  email: string;
  code: string;
  new_password: string;
}

export interface MessageResponse {
  message: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
}

export interface UserRead {
  id: string;
  org_id: string;
  email: string;
  first_name?: string | null;
  role: UserRole;
  is_active?: boolean;
  created_at: string;
}

export interface UserCreate {
  email: string;
  first_name?: string | null;
  password: string;
  role: UserRole;
}

export interface UserUpdateRequest {
  role?: UserRole;
  is_active?: boolean;
}

export interface TeamMemberListParams {
  page?: number;
  page_size?: number;
  search?: string;
  role?: UserRole;
  is_active?: boolean;
}

export type TeamMemberListResponse = PaginatedResponse<UserRead>;

export interface TeamInvitationCreate {
  email: string;
  first_name?: string | null;
  role: UserRole;
}

export interface TeamInvitationRead {
  id: string;
  org_id: string;
  email: string;
  first_name?: string | null;
  role: UserRole;
  invited_by_user_id: string | null;
  expires_at: string;
  accepted_at: string | null;
  rejected_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export type TeamInvitationListResponse = PaginatedResponse<TeamInvitationRead>;

export interface TeamInvitationAcceptRequest {
  token: string;
  first_name?: string | null;
  password: string;
}

export interface TeamInvitationRejectRequest {
  token: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
}

export interface AccountRead {
  id: string;
  org_id: string;
  email: string;
  first_name?: string | null;
  role: UserRole;
  organization: OrganizationSummary;
  email_verified: boolean;
  email_verified_at: string | null;
  created_at: string;
}

export interface UpdateProfileRequest {
  first_name: string;
}

export interface UserSessionRead {
  id: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
  is_current: boolean;
}

export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}

export interface ChangePasswordResponse extends MessageResponse {
  access_token: string;
  token_type: string;
}

/* Pagination envelope shared by list endpoints */

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  has_next: boolean;
  has_previous: boolean;
}

/* Jobs (/api/v1/jobs) */

export type JobStatus = "open" | "closed";

export type EmploymentType =
  | "full_time"
  | "part_time"
  | "contract"
  | "internship"
  | "temporary";

export type EducationLevel =
  | "high_school"
  | "associate"
  | "bachelor"
  | "master"
  | "doctorate";

export interface JobSkillInput {
  name: string;
  category?: string | null;
  weight?: number;
}

export interface JobSkillRead {
  name: string;
  category: string | null;
  weight: number;
}

export interface JobCreate {
  title: string;
  description: string;
  department?: string | null;
  location?: string | null;
  employment_type?: EmploymentType | null;
  experience_min?: number | null;
  experience_max?: number | null;
  education_min_level?: EducationLevel | null;
  required_certifications?: string[];
  status?: JobStatus;
  required_skills?: JobSkillInput[];
  preferred_skills?: JobSkillInput[];
}

export interface JobUpdate {
  title?: string;
  description?: string;
  department?: string | null;
  location?: string | null;
  employment_type?: EmploymentType | null;
  experience_min?: number | null;
  experience_max?: number | null;
  education_min_level?: EducationLevel | null;
  required_certifications?: string[];
  status?: JobStatus;
  required_skills?: JobSkillInput[];
  preferred_skills?: JobSkillInput[];
}

export interface JobRead {
  id: string;
  org_id: string;
  created_by_user_id: string | null;
  title: string;
  description: string;
  department: string | null;
  location: string | null;
  employment_type: EmploymentType | null;
  experience_min: number | null;
  experience_max: number | null;
  education_min_level: EducationLevel | null;
  required_certifications: string[];
  status: JobStatus;
  is_anonymized: boolean;
  required_skills: JobSkillRead[];
  preferred_skills: JobSkillRead[];
  created_at: string;
  updated_at: string;
}

export type JobListResponse = PaginatedResponse<JobRead>;

export interface JobListParams {
  page?: number;
  page_size?: number;
  search?: string;
  status?: JobStatus;
  department?: string;
  sort_by?: "created_at" | "updated_at" | "title";
  sort_order?: "asc" | "desc";
}

/* Resumes & Upload Batches (/api/v1/jobs/{id}/resumes, /resumes/{id}, /upload-batches/{id}) */

export type ProcessingStatus = "pending" | "processing" | "completed" | "failed";

export interface ResumeRead {
  id: string;
  org_id: string;
  job_id: string;
  candidate_id: string;
  upload_batch_id: string | null;
  original_filename: string;
  file_size: number;
  mime_type: string;
  sha256_hash: string;
  processing_status: ProcessingStatus;
  extraction_error: string | null;
  page_count: number | null;
  processing_started_at: string | null;
  processed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ResumeDetail extends ResumeRead {
  extracted_text: string | null;
}

export type ResumeListResponse = PaginatedResponse<ResumeRead>;

export interface UploadResult {
  filename: string;
  status: "accepted" | "rejected";
  resume_id: string | null;
  reason: string | null;
}

export interface UploadBatchRead {
  id: string;
  org_id: string;
  job_id: string;
  uploaded_by_user_id: string | null;
  total_files: number;
  accepted_files: number;
  rejected_files: number;
  completed_files: number;
  failed_files: number;
  created_at: string;
  updated_at: string;
}

export interface ResumeUploadResponse {
  batch: UploadBatchRead;
  results: UploadResult[];
}

/* AI Extraction (/api/v1/resumes/{id}/extraction) */

export type ExtractionStatus =
  | "not_started"
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export interface ProfessionalSummary {
  summary: string | null;
  primary_technical_domain: string | null;
  career_highlights: string[];
  evidence: string[];
}

export interface ProfileSkill {
  name: string;
  category: string | null;
  evidence: string | null;
  proficiency: string | null;
}

export interface WorkExperience {
  company_name: string | null;
  job_title: string | null;
  employment_type: string | null;
  start_date: string | null;
  end_date: string | null;
  responsibilities: string[];
  achievements: string[];
  technologies: string[];
  evidence: string[];
}

export interface Education {
  institution: string | null;
  degree: string | null;
  field_of_study: string | null;
  graduation_year: string | null;
  relevant_information: string[];
  evidence: string[];
}

export interface Project {
  name: string | null;
  description: string | null;
  technologies: string[];
  contributions: string[];
  achievements: string[];
  evidence: string[];
}

export interface Certification {
  name: string | null;
  issuer: string | null;
  issue_date: string | null;
  evidence: string[];
}

export interface Achievement {
  description: string;
  achievement_type:
    | "professional_achievement"
    | "award"
    | "measurable_result"
    | "other"
    | null;
  evidence: string[];
}

export interface AdditionalProfessionalInformation {
  tools: string[];
  frameworks: string[];
  platforms: string[];
  languages: string[];
  other: string[];
}

export interface ResumeProfile {
  professional_summary: ProfessionalSummary;
  skills: ProfileSkill[];
  work_experience: WorkExperience[];
  education: Education[];
  projects: Project[];
  certifications: Certification[];
  achievements: Achievement[];
  additional_information: AdditionalProfessionalInformation;
}

export interface ResumeExtractionRead {
  resume_id: string;
  extraction_status: ExtractionStatus;
  structured_profile: ResumeProfile | null;
  model_name: string | null;
  prompt_version: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  total_tokens: number | null;
  estimated_cost: string | number | null;
  processing_duration_ms: number | null;
  attempt_number: number | null;
  error_category: string | null;
  processing_timestamp: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/* Candidates (/api/v1/candidates) */

export interface CandidateLatestResume {
  id: string;
  job_id: string;
  job_title: string;
  processing_status: ProcessingStatus;
  uploaded_at: string;
  processed_at: string | null;
}

export interface CandidateSummary {
  id: string;
  org_id: string;
  full_name: string | null;
  email: string | null;
  resume_count: number;
  latest_resume: CandidateLatestResume | null;
  extraction_status: ExtractionStatus;
  skills: string[];
  created_at: string;
  updated_at: string;
}

export type CandidateListResponse = PaginatedResponse<CandidateSummary>;

export interface CandidateListParams {
  page?: number;
  page_size?: number;
  search?: string;
  job_id?: string;
  extraction_status?: ExtractionStatus;
  skill?: string;
  sort_by?: "created_at";
  sort_order?: "asc" | "desc";
}

export interface CandidateResumeExtractionRead {
  extraction_status: ExtractionStatus;
  attempt_number: number | null;
  error_category: string | null;
  created_at: string | null;
  updated_at: string | null;
  structured_profile: ResumeProfile | null;
}

export interface CandidateResumeRead {
  id: string;
  job_id: string;
  job_title: string;
  original_filename: string;
  file_size: number;
  mime_type: string;
  page_count: number | null;
  processing_status: ProcessingStatus;
  processing_started_at: string | null;
  processed_at: string | null;
  uploaded_at: string;
  updated_at: string;
  extraction: CandidateResumeExtractionRead;
}

export interface CandidateJobRead {
  id: string;
  title: string;
  department: string | null;
  status: JobStatus;
  archived_at: string | null;
  resume_count: number;
}

export interface CandidateDetail {
  id: string;
  org_id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  created_at: string;
  updated_at: string;
  resume_count: number;
  extraction_status: ExtractionStatus;
  skills: string[];
  extracted_profile: ResumeProfile | null;
  jobs: CandidateJobRead[];
  resumes: CandidateResumeRead[];
}

/* Job Matching (/api/v1/jobs/{id}/matches) */

export type MatchStatus =
  | "matched"
  | "insufficient_job_requirements"
  | "no_extraction"
  | "extraction_pending"
  | "extraction_processing"
  | "extraction_failed"
  | "extraction_invalid";

export type EvidenceType = "direct" | "inferred";
export type EvidenceSource =
  | "skills"
  | "additional_information"
  | "work_experience"
  | "projects";

export interface SkillEvidence {
  evidence_type: EvidenceType;
  source: EvidenceSource;
  location: string;
  matched_text: string;
  context: string | null;
}

export interface MatchedSkill {
  name: string;
  weight: number;
  matched_as: string;
  evidence_type: EvidenceType;
  evidence: SkillEvidence[];
}

export interface MissingSkill {
  name: string;
  weight: number;
  missing_evidence: string;
}

export interface SignalScore {
  status: "evaluated" | "not_evaluated";
  reason_code: string | null;
  explanation: string;
  configured_weight: number;
  applied_weight: number;
  score: number | null;
  contribution: number | null;
}

export interface RequiredSkillsSignal extends SignalScore {
  matched_skills: MatchedSkill[];
  missing_skills: MissingSkill[];
  matched_weight: number;
  total_weight: number;
}

export interface PreferredSkillsSignal extends SignalScore {
  matched_skills: MatchedSkill[];
  missing_skills: MissingSkill[];
  matched_weight: number;
  total_weight: number;
}

export interface ExperienceSignal extends SignalScore {
  required_min_years: number | null;
  required_max_years: number | null;
  candidate_experience_years: number | null;
  dated_roles_used: number;
  roles_total: number;
  roles_without_usable_dates: number;
  comparison:
    | "below_minimum"
    | "meets_minimum"
    | "within_range"
    | "above_maximum"
    | null;
}

export interface EducationSignal extends SignalScore {
  required_level: EducationLevel | null;
  candidate_level: EducationLevel | null;
  candidate_degree: string | null;
  comparison:
    | "below_requirement"
    | "meets_requirement"
    | "exceeds_requirement"
    | "no_education_evidence"
    | null;
}

export interface CertificationSignal extends SignalScore {
  matched_certifications: string[];
  missing_certifications: string[];
}

export interface SignalBreakdown {
  required_skills: RequiredSkillsSignal;
  relevant_experience: ExperienceSignal;
  preferred_skills: PreferredSkillsSignal;
  education: EducationSignal;
  certifications: CertificationSignal;
}

export interface MatchWeights {
  required_skills: number;
  relevant_experience: number;
  preferred_skills: number;
  education: number;
  certifications: number;
}

export interface MatchJobInfo {
  id: string;
  title: string;
  experience_min: number | null;
  experience_max: number | null;
}

export interface CandidateMatchRead {
  candidate_id: string;
  full_name: string | null;
  email: string | null;
  match_status: MatchStatus;
  overall_score: number | null;
  matched_required_skills: string[];
  missing_required_skills: string[];
  matched_preferred_skills: string[];
  required_skill_coverage: number | null;
  evidence_completeness: number | null;
  applied_weights: Record<string, number> | null;
  signals: SignalBreakdown | null;
  missing_or_insufficient_evidence: string[];
  resume_id: string | null;
  extraction_id: string | null;
}

export interface JobMatchListResponse {
  job: MatchJobInfo;
  configured_weights: MatchWeights;
  items: CandidateMatchRead[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  has_next: boolean;
  has_previous: boolean;
}

export interface JobMatchListParams {
  page?: number;
  page_size?: number;
  min_score?: number;
  sort_by?: "score" | "created_at";
  sort_order?: "asc" | "desc";
}

/* Recruiter Workflow (/api/v1/jobs/{id}/candidates/{candidate_id}/*) */

export type ApplicationStatus =
  | "new"
  | "shortlisted"
  | "interview"
  | "selected"
  | "hired"
  | "rejected"
  | "withdrawn";

export type DecisionAction =
  | "move_to_interview"
  | "select"
  | "reject"
  | "hire"
  | "withdraw";

export type HistoryAction =
  | "shortlist_added"
  | "shortlist_removed"
  | "status_updated"
  | DecisionAction;

export interface CandidateStatusUpdate {
  status: ApplicationStatus;
  reason?: string | null;
}

export interface DecisionCreate {
  decision: DecisionAction;
  reason?: string | null;
}

export interface CandidateApplicationRead {
  id: string;
  org_id: string;
  job_id: string;
  candidate_id: string;
  status: ApplicationStatus;
  created_at: string;
  updated_at: string;
}

export interface ShortlistCandidateRead {
  application_id: string;
  candidate_id: string;
  full_name: string | null;
  email: string | null;
  status: ApplicationStatus;
  created_at: string;
  updated_at: string;
}

export interface ShortlistListResponse {
  job_id: string;
  items: ShortlistCandidateRead[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  has_next: boolean;
  has_previous: boolean;
}

export interface CandidateApplicationHistoryRead {
  id: string;
  org_id: string;
  job_id: string;
  candidate_id: string;
  previous_status: ApplicationStatus;
  new_status: ApplicationStatus;
  action: HistoryAction;
  reason: string | null;
  recruiter_user_id: string;
  created_at: string;
}

export interface CandidateDecisionRead {
  application: CandidateApplicationRead;
  history: CandidateApplicationHistoryRead | null;
}

export interface CandidateHistoryListResponse {
  job_id: string;
  candidate_id: string;
  items: CandidateApplicationHistoryRead[];
  total: number;
}

/* Interviews & Feedback (/api/v1/interviews, /candidates/{id}/interviews, /jobs/{id}/interviews) */

export type InterviewRound =
  | "screening"
  | "technical"
  | "system_design"
  | "behavioral"
  | "managerial"
  | "final"
  | "other";

export type InterviewType =
  | "video"
  | "phone"
  | "in_person"
  | "panel"
  | "technical_test";

export type InterviewStatus =
  | "scheduled"
  | "completed"
  | "cancelled"
  | "no_show";

export type InterviewRecommendation =
  | "strong_hire"
  | "hire"
  | "neutral"
  | "no_hire"
  | "strong_no_hire";

export type InterviewScope = "all" | "upcoming" | "past";

export interface InterviewMemberRead {
  id: string;
  email: string;
  role: UserRole;
}

export interface InterviewCreate {
  candidate_id: string;
  job_id: string;
  title: string;
  interview_round?: InterviewRound;
  interview_type?: InterviewType;
  scheduled_at: string;
  duration_minutes?: number;
  interviewer_user_id?: string | null;
  location_or_link?: string | null;
  notes?: string | null;
}

export interface InterviewUpdate {
  title?: string;
  interview_round?: InterviewRound;
  interview_type?: InterviewType;
  scheduled_at?: string;
  duration_minutes?: number;
  interviewer_user_id?: string | null;
  location_or_link?: string | null;
  notes?: string | null;
}

export interface InterviewCancelRequest {
  reason?: string | null;
}

export interface InterviewStatusUpdate {
  status: InterviewStatus;
  reason?: string | null;
}

export interface InterviewFeedbackCreate {
  technical_skills_rating: number;
  communication_rating: number;
  problem_solving_rating: number;
  overall_rating: number;
  strengths?: string | null;
  weaknesses?: string | null;
  comments?: string | null;
  recommendation: InterviewRecommendation;
}

export interface InterviewFeedbackRead {
  id: string;
  org_id: string;
  interview_id: string;
  reviewer_user_id: string | null;
  reviewer_email: string | null;
  technical_skills_rating: number;
  communication_rating: number;
  problem_solving_rating: number;
  overall_rating: number;
  strengths: string | null;
  weaknesses: string | null;
  comments: string | null;
  recommendation: InterviewRecommendation;
  created_at: string;
  updated_at: string;
}

export interface InterviewRead {
  id: string;
  org_id: string;
  candidate_id: string;
  candidate_name: string | null;
  candidate_email: string | null;
  job_id: string;
  job_title: string;
  job_archived: boolean;
  interviewer_user_id: string | null;
  interviewer_email: string | null;
  created_by_user_id: string | null;
  title: string;
  interview_round: InterviewRound;
  interview_type: InterviewType;
  scheduled_at: string;
  duration_minutes: number;
  status: InterviewStatus;
  location_or_link: string | null;
  notes: string | null;
  cancellation_reason: string | null;
  feedback_count: number;
  created_at: string;
  updated_at: string;
}

export interface InterviewDetailRead extends InterviewRead {
  feedback: InterviewFeedbackRead[];
}

export type InterviewListResponse = PaginatedResponse<InterviewRead>;

export interface InterviewListParams {
  page?: number;
  page_size?: number;
  search?: string;
  status?: InterviewStatus;
  interview_round?: InterviewRound;
  interview_type?: InterviewType;
  job_id?: string;
  candidate_id?: string;
  interviewer_user_id?: string;
  scope?: InterviewScope;
  date_from?: string;
  date_to?: string;
  sort_by?: "scheduled_at" | "created_at";
  sort_order?: "asc" | "desc";
}

export interface InterviewFeedbackListResponse {
  interview_id: string;
  items: InterviewFeedbackRead[];
  total: number;
}

/* Analytics (/api/v1/analytics/*) */

export type AnalyticsGranularity = "day" | "week" | "month";

export interface AnalyticsDateRange {
  date_from: string | null;
  date_to: string | null;
}

export interface AnalyticsDateParams {
  date_from?: string;
  date_to?: string;
}

export interface AnalyticsOverviewRead {
  date_range: AnalyticsDateRange;
  total_jobs: number;
  active_jobs: number;
  closed_jobs: number;
  total_candidates: number;
  total_resumes: number;
  total_interviews: number;
  completed_interviews: number;
  hired_candidates: number;
  avg_time_to_hire_days: number | null;
  time_to_hire_sample_size: number;
  methodology_note: string;
}

export interface FunnelStageRead {
  stage:
    | "entered_workflow"
    | "shortlisted"
    | "interview"
    | "selected"
    | "hired"
    | "rejected"
    | "withdrawn";
  label: string;
  count: number;
  current_count: number;
  conversion_from_entered_pct: number | null;
  conversion_from_previous_pct: number | null;
}

export interface HiringFunnelRead {
  date_range: AnalyticsDateRange;
  entered_workflow: number;
  stages: FunnelStageRead[];
  methodology_note: string;
}

export interface JobPerformanceItemRead {
  job_id: string;
  title: string;
  department: string | null;
  status: JobStatus;
  created_at: string;
  candidates_count: number;
  shortlisted_count: number;
  interviewed_count: number;
  hired_count: number;
  rejected_count: number;
  shortlist_rate_pct: number | null;
  hire_rate_pct: number | null;
  interview_to_hire_pct: number | null;
}

export interface JobPerformanceListResponse {
  date_range: AnalyticsDateRange;
  items: JobPerformanceItemRead[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  has_next: boolean;
  has_previous: boolean;
}

export interface DistributionBucketRead {
  key: string;
  count: number;
}

export interface FeedbackAveragesRead {
  technical_skills: number | null;
  communication: number | null;
  problem_solving: number | null;
  overall: number | null;
}

export interface InterviewAnalyticsRead {
  date_range: AnalyticsDateRange;
  total_interviews: number;
  scheduled_count: number;
  completed_count: number;
  cancelled_count: number;
  no_show_count: number;
  completion_rate_pct: number | null;
  by_round: DistributionBucketRead[];
  by_type: DistributionBucketRead[];
  feedback_count: number;
  recommendations: DistributionBucketRead[];
  averages: FeedbackAveragesRead;
}

export interface TrendPointRead {
  period: string;
  count: number;
}

export interface AnalyticsTrendsRead {
  date_range: AnalyticsDateRange;
  granularity: AnalyticsGranularity;
  candidates: TrendPointRead[];
  interviews: TrendPointRead[];
  hires: TrendPointRead[];
}

/* Templates (/api/v1/templates) */

export type TemplateCategory = "job_description" | "email" | "interview";

export interface TemplateCreate {
  name: string;
  category: TemplateCategory;
  description?: string | null;
  subject?: string | null;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface TemplateUpdate {
  name?: string;
  category?: TemplateCategory;
  description?: string | null;
  subject?: string | null;
  content?: string | null;
  metadata?: Record<string, unknown>;
}

export interface TemplateRead {
  id: string;
  org_id: string;
  created_by_user_id: string | null;
  created_by_email: string | null;
  name: string;
  category: TemplateCategory;
  description: string | null;
  subject: string | null;
  content: string;
  metadata: Record<string, unknown>;
  placeholders: string[];
  created_at: string;
  updated_at: string;
}

export interface TemplateListResponse extends PaginatedResponse<TemplateRead> {
  allowed_email_placeholders: string[];
}

export interface TemplateListParams {
  page?: number;
  page_size?: number;
  category?: TemplateCategory;
  search?: string;
}

export interface TemplateRenderRequest {
  values: Record<string, string>;
}

export interface TemplateRenderResponse {
  template_id: string;
  rendered_subject: string | null;
  rendered_content: string;
  used_placeholders: string[];
  unknown_placeholders: string[];
}

/* Notifications (/api/v1/notifications) */

export type NotificationType =
  | "interview_scheduled"
  | "interview_rescheduled"
  | "interview_cancelled"
  | "interview_completed"
  | "interview_no_show"
  | "candidate_added"
  | "candidate_shortlisted"
  | "candidate_removed_from_shortlist"
  | "candidate_status_changed"
  | "hiring_decision_recorded"
  | "resume_processing_completed"
  | "resume_processing_failed"
  | "job_created"
  | "job_status_changed"
  | "job_archived"
  | "team_member_added";

export type NotificationReadFilter = "all" | "unread" | "read";

export type RelatedEntityType =
  | "interview"
  | "candidate"
  | "job"
  | "application";

export interface NotificationRead {
  id: string;
  org_id: string;
  recipient_user_id: string;
  actor_user_id: string | null;
  notification_type: NotificationType;
  title: string;
  message: string;
  related_entity_type: RelatedEntityType | null;
  related_entity_id: string | null;
  action_url: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationListResponse
  extends PaginatedResponse<NotificationRead> {
  unread_count: number;
}

export interface NotificationListParams {
  page?: number;
  page_size?: number;
  status?: NotificationReadFilter;
  type?: NotificationType;
  search?: string;
}

export interface NotificationUnreadCountResponse {
  unread_count: number;
}

export interface NotificationMarkAllReadResponse {
  updated_count: number;
  unread_count: number;
}

/* Candidates Create / Update (/api/v1/candidates) */

export interface CandidateCreate {
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface CandidateUpdate {
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
}

/* Audit Logs (/api/v1/audit-logs) */

export interface AuditLogRead {
  id: string;
  org_id: string;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

export type AuditLogListResponse = PaginatedResponse<AuditLogRead>;

export interface AuditLogListParams {
  page?: number;
  page_size?: number;
  action?: string;
  entity_type?: string;
  entity_id?: string;
}
