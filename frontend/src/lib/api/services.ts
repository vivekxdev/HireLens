import { apiRequest } from "@/lib/api/client";
import { getApiBaseUrl } from "@/lib/api/config";
import { ApiError, extractErrorMessage } from "@/lib/api/errors";
import { getStoredAccessToken } from "@/lib/api/token-storage";
import type {
  AccountRead,
  AnalyticsDateParams,
  AnalyticsGranularity,
  AnalyticsOverviewRead,
  AnalyticsTrendsRead,
  AuditLogListParams,
  AuditLogListResponse,
  CandidateApplicationRead,
  CandidateCreate,
  CandidateDecisionRead,
  CandidateDetail,
  CandidateHistoryListResponse,
  CandidateListParams,
  CandidateListResponse,
  CandidateStatusUpdate,
  CandidateUpdate,
  ChangePasswordRequest,
  ChangePasswordResponse,
  DecisionCreate,
  ForgotPasswordRequest,
  HealthResponse,
  HiringFunnelRead,
  InterviewAnalyticsRead,
  InterviewCancelRequest,
  InterviewCreate,
  InterviewDetailRead,
  InterviewFeedbackCreate,
  InterviewFeedbackListResponse,
  InterviewFeedbackRead,
  InterviewListParams,
  InterviewListResponse,
  InterviewMemberRead,
  InterviewRead,
  InterviewStatusUpdate,
  InterviewUpdate,
  JobCreate,
  JobListParams,
  JobListResponse,
  JobMatchListParams,
  JobMatchListResponse,
  JobPerformanceListResponse,
  JobRead,
  JobUpdate,
  LoginRequest,
  MessageResponse,
  NotificationListParams,
  NotificationListResponse,
  NotificationMarkAllReadResponse,
  NotificationRead,
  NotificationUnreadCountResponse,
  ProcessingStatus,
  RegisterRequest,
  ResendVerificationRequest,
  ResetPasswordRequest,
  ResumeDetail,
  ResumeExtractionRead,
  ResumeListResponse,
  ResumeUploadResponse,
  ShortlistListResponse,
  TemplateCreate,
  TemplateListParams,
  TemplateListResponse,
  TemplateRead,
  TemplateRenderRequest,
  TemplateRenderResponse,
  TemplateUpdate,
  TokenResponse,
  TeamInvitationAcceptRequest,
  TeamInvitationCreate,
  TeamInvitationListResponse,
  TeamInvitationRead,
  TeamInvitationRejectRequest,
  TeamMemberListParams,
  TeamMemberListResponse,
  UpdateProfileRequest,
  UploadBatchRead,
  UserCreate,
  UserRead,
  UserSessionRead,
  UserUpdateRequest,
  VerifyEmailRequest,
} from "@/lib/types/api";

export const healthApi = {
  check(signal?: AbortSignal): Promise<HealthResponse> {
    return apiRequest<HealthResponse>("/health", {
      token: null,
      skipUnauthorizedHandler: true,
      signal,
    });
  },
};

export const authApi = {
  register(payload: RegisterRequest): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/auth/register", {
      method: "POST",
      body: payload,
      token: null,
      skipUnauthorizedHandler: true,
    });
  },

  login(payload: LoginRequest): Promise<TokenResponse> {
    return apiRequest<TokenResponse>("/auth/login", {
      method: "POST",
      body: payload,
      token: null,
      skipUnauthorizedHandler: true,
    });
  },

  verifyEmail(payload: VerifyEmailRequest): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/auth/verify-email", {
      method: "POST",
      body: payload,
      token: null,
      skipUnauthorizedHandler: true,
    });
  },

  resendVerification(
    payload: ResendVerificationRequest
  ): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/auth/resend-verification", {
      method: "POST",
      body: payload,
      token: null,
      skipUnauthorizedHandler: true,
    });
  },

  forgotPassword(payload: ForgotPasswordRequest): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/auth/forgot-password", {
      method: "POST",
      body: payload,
      token: null,
      skipUnauthorizedHandler: true,
    });
  },

  resetPassword(payload: ResetPasswordRequest): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/auth/reset-password", {
      method: "POST",
      body: payload,
      token: null,
      skipUnauthorizedHandler: true,
    });
  },

  me(options?: {
    token?: string;
    skipUnauthorizedHandler?: boolean;
    signal?: AbortSignal;
  }): Promise<UserRead> {
    return apiRequest<UserRead>("/auth/me", {
      token: options?.token,
      skipUnauthorizedHandler: options?.skipUnauthorizedHandler,
      signal: options?.signal,
    });
  },

  account(signal?: AbortSignal): Promise<AccountRead> {
    return apiRequest<AccountRead>("/auth/account", { signal });
  },

  updateProfile(payload: UpdateProfileRequest): Promise<UserRead> {
    return apiRequest<UserRead>("/auth/profile", {
      method: "PATCH",
      body: payload,
    });
  },

  sessions(signal?: AbortSignal): Promise<UserSessionRead[]> {
    return apiRequest<UserSessionRead[]>("/auth/sessions", { signal });
  },

  revokeSession(sessionId: string): Promise<void> {
    return apiRequest<void>(`/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    });
  },

  logout(token?: string | null): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/auth/logout", {
      method: "POST",
      ...(token !== undefined ? { token } : {}),
      skipUnauthorizedHandler: true,
    });
  },

  logoutAll(): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/auth/logout-all", {
      method: "POST",
    });
  },

  changePassword(
    payload: ChangePasswordRequest
  ): Promise<ChangePasswordResponse> {
    return apiRequest<ChangePasswordResponse>("/auth/change-password", {
      method: "POST",
      body: payload,
    });
  },
};

export const usersApi = {
  list(
    params?: TeamMemberListParams,
    signal?: AbortSignal
  ): Promise<TeamMemberListResponse> {
    return apiRequest<TeamMemberListResponse>("/users", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  create(payload: UserCreate): Promise<UserRead> {
    return apiRequest<UserRead>("/users", {
      method: "POST",
      body: payload,
    });
  },

  update(userId: string, payload: UserUpdateRequest): Promise<UserRead> {
    return apiRequest<UserRead>(`/users/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: payload,
    });
  },

  remove(userId: string): Promise<void> {
    return apiRequest<void>(`/users/${encodeURIComponent(userId)}`, {
      method: "DELETE",
    });
  },

  listInvitations(
    params?: { page?: number; page_size?: number },
    signal?: AbortSignal
  ): Promise<TeamInvitationListResponse> {
    return apiRequest<TeamInvitationListResponse>("/users/invitations", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  createInvitation(payload: TeamInvitationCreate): Promise<TeamInvitationRead> {
    return apiRequest<TeamInvitationRead>("/users/invitations", {
      method: "POST",
      body: payload,
    });
  },

  revokeInvitation(invitationId: string): Promise<void> {
    return apiRequest<void>(
      `/users/invitations/${encodeURIComponent(invitationId)}`,
      { method: "DELETE" }
    );
  },

  acceptInvitation(payload: TeamInvitationAcceptRequest): Promise<UserRead> {
    return apiRequest<UserRead>("/users/invitations/accept", {
      method: "POST",
      body: payload,
      token: null,
      skipUnauthorizedHandler: true,
    });
  },

  rejectInvitation(
    payload: TeamInvitationRejectRequest
  ): Promise<MessageResponse> {
    return apiRequest<MessageResponse>("/users/invitations/reject", {
      method: "POST",
      body: payload,
      token: null,
      skipUnauthorizedHandler: true,
    });
  },
};

export const jobsApi = {
  list(params?: JobListParams, signal?: AbortSignal): Promise<JobListResponse> {
    return apiRequest<JobListResponse>("/api/v1/jobs", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  get(jobId: string, signal?: AbortSignal): Promise<JobRead> {
    return apiRequest<JobRead>(`/api/v1/jobs/${jobId}`, { signal });
  },

  create(payload: JobCreate): Promise<JobRead> {
    return apiRequest<JobRead>("/api/v1/jobs", {
      method: "POST",
      body: payload,
    });
  },

  update(jobId: string, payload: JobUpdate): Promise<JobRead> {
    return apiRequest<JobRead>(`/api/v1/jobs/${jobId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  archive(jobId: string): Promise<void> {
    return apiRequest<void>(`/api/v1/jobs/${jobId}`, {
      method: "DELETE",
    });
  },
};

export const resumesApi = {
  upload(jobId: string, files: File[]): Promise<ResumeUploadResponse> {
    const formData = new FormData();
    files.forEach((file) => {
      formData.append("files", file);
    });
    return apiRequest<ResumeUploadResponse>(`/api/v1/jobs/${jobId}/resumes`, {
      method: "POST",
      body: formData,
    });
  },

  listForJob(
    jobId: string,
    params?: { page?: number; page_size?: number; status?: ProcessingStatus },
    signal?: AbortSignal
  ): Promise<ResumeListResponse> {
    return apiRequest<ResumeListResponse>(`/api/v1/jobs/${jobId}/resumes`, {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  get(resumeId: string, signal?: AbortSignal): Promise<ResumeDetail> {
    return apiRequest<ResumeDetail>(`/api/v1/resumes/${resumeId}`, { signal });
  },

  getExtraction(
    resumeId: string,
    signal?: AbortSignal
  ): Promise<ResumeExtractionRead> {
    return apiRequest<ResumeExtractionRead>(
      `/api/v1/resumes/${resumeId}/extraction`,
      { signal }
    );
  },

  getUploadBatch(batchId: string, signal?: AbortSignal): Promise<UploadBatchRead> {
    return apiRequest<UploadBatchRead>(`/api/v1/upload-batches/${batchId}`, {
      signal,
    });
  },

  async download(resumeId: string, signal?: AbortSignal): Promise<Blob> {
    const token = getStoredAccessToken();
    const headers = new Headers();
    if (token) headers.set("Authorization", `Bearer ${token}`);

    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort(signal?.reason);
    if (signal) {
      if (signal.aborted) {
        controller.abort(signal.reason);
      } else {
        signal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 60_000);

    let response: Response;
    try {
      response = await fetch(
        `${getApiBaseUrl()}/api/v1/resumes/${encodeURIComponent(resumeId)}/download`,
        { headers, signal: controller.signal }
      );
    } catch (error) {
      if (timedOut) {
        throw new ApiError(
          "The download timed out. Please try again.",
          0,
          { isNetworkError: true }
        );
      }
      if (
        signal?.aborted ||
        (error instanceof DOMException && error.name === "AbortError")
      ) {
        throw error;
      }
      throw new ApiError(
        "Unable to reach the HireLens API. Verify the backend server is running.",
        0,
        { isNetworkError: true }
      );
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onExternalAbort);
    }

    if (!response.ok) {
      let body: unknown;
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        try {
          body = await response.json();
        } catch {
          body = undefined;
        }
      }
      throw new ApiError(
        extractErrorMessage(response.status, body),
        response.status,
        { detail: body }
      );
    }
    return response.blob();
  },

  remove(resumeId: string): Promise<void> {
    return apiRequest<void>(`/api/v1/resumes/${encodeURIComponent(resumeId)}`, {
      method: "DELETE",
    });
  },

  retryExtraction(resumeId: string): Promise<{ status: string }> {
    return apiRequest<{ status: string }>(
      `/api/v1/resumes/${encodeURIComponent(resumeId)}/retry-extraction`,
      { method: "POST" }
    );
  },
};

export const candidatesApi = {
  list(
    params?: CandidateListParams,
    signal?: AbortSignal
  ): Promise<CandidateListResponse> {
    return apiRequest<CandidateListResponse>("/api/v1/candidates", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  get(candidateId: string, signal?: AbortSignal): Promise<CandidateDetail> {
    return apiRequest<CandidateDetail>(`/api/v1/candidates/${candidateId}`, {
      signal,
    });
  },

  create(payload: CandidateCreate): Promise<CandidateDetail> {
    return apiRequest<CandidateDetail>("/api/v1/candidates", {
      method: "POST",
      body: payload,
    });
  },

  update(
    candidateId: string,
    payload: CandidateUpdate
  ): Promise<CandidateDetail> {
    return apiRequest<CandidateDetail>(
      `/api/v1/candidates/${encodeURIComponent(candidateId)}`,
      { method: "PATCH", body: payload }
    );
  },

  archive(candidateId: string): Promise<void> {
    return apiRequest<void>(
      `/api/v1/candidates/${encodeURIComponent(candidateId)}`,
      { method: "DELETE" }
    );
  },
};

export const matchesApi = {
  listForJob(
    jobId: string,
    params?: JobMatchListParams,
    signal?: AbortSignal
  ): Promise<JobMatchListResponse> {
    return apiRequest<JobMatchListResponse>(`/api/v1/jobs/${jobId}/matches`, {
      query: params ? { ...params } : undefined,
      signal,
    });
  },
};

export const workflowApi = {
  addToShortlist(
    jobId: string,
    candidateId: string
  ): Promise<CandidateApplicationRead> {
    return apiRequest<CandidateApplicationRead>(
      `/api/v1/jobs/${jobId}/candidates/${candidateId}/shortlist`,
      { method: "POST" }
    );
  },

  removeFromShortlist(jobId: string, candidateId: string): Promise<void> {
    return apiRequest<void>(
      `/api/v1/jobs/${jobId}/candidates/${candidateId}/shortlist`,
      { method: "DELETE" }
    );
  },

  listShortlist(
    jobId: string,
    params?: { page?: number; page_size?: number },
    signal?: AbortSignal
  ): Promise<ShortlistListResponse> {
    return apiRequest<ShortlistListResponse>(`/api/v1/jobs/${jobId}/shortlist`, {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  updateStatus(
    jobId: string,
    candidateId: string,
    payload: CandidateStatusUpdate
  ): Promise<CandidateApplicationRead | null> {
    return apiRequest<CandidateApplicationRead | null>(
      `/api/v1/jobs/${jobId}/candidates/${candidateId}/status`,
      { method: "PATCH", body: payload }
    );
  },

  recordDecision(
    jobId: string,
    candidateId: string,
    payload: DecisionCreate
  ): Promise<CandidateDecisionRead> {
    return apiRequest<CandidateDecisionRead>(
      `/api/v1/jobs/${jobId}/candidates/${candidateId}/decisions`,
      { method: "POST", body: payload }
    );
  },

  getHistory(
    jobId: string,
    candidateId: string,
    signal?: AbortSignal
  ): Promise<CandidateHistoryListResponse> {
    return apiRequest<CandidateHistoryListResponse>(
      `/api/v1/jobs/${jobId}/candidates/${candidateId}/history`,
      { signal }
    );
  },
};

export const interviewsApi = {
  list(
    params?: InterviewListParams,
    signal?: AbortSignal
  ): Promise<InterviewListResponse> {
    return apiRequest<InterviewListResponse>("/api/v1/interviews", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  get(
    interviewId: string,
    signal?: AbortSignal
  ): Promise<InterviewDetailRead> {
    return apiRequest<InterviewDetailRead>(
      `/api/v1/interviews/${interviewId}`,
      { signal }
    );
  },

  listMembers(signal?: AbortSignal): Promise<InterviewMemberRead[]> {
    return apiRequest<InterviewMemberRead[]>("/api/v1/interviews/members", {
      signal,
    });
  },

  create(payload: InterviewCreate): Promise<InterviewRead> {
    return apiRequest<InterviewRead>("/api/v1/interviews", {
      method: "POST",
      body: payload,
    });
  },

  update(
    interviewId: string,
    payload: InterviewUpdate
  ): Promise<InterviewRead> {
    return apiRequest<InterviewRead>(`/api/v1/interviews/${interviewId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  cancel(
    interviewId: string,
    payload?: InterviewCancelRequest
  ): Promise<InterviewRead> {
    return apiRequest<InterviewRead>(
      `/api/v1/interviews/${interviewId}/cancel`,
      { method: "POST", body: payload ?? {} }
    );
  },

  updateStatus(
    interviewId: string,
    payload: InterviewStatusUpdate
  ): Promise<InterviewRead> {
    return apiRequest<InterviewRead>(
      `/api/v1/interviews/${interviewId}/status`,
      { method: "PATCH", body: payload }
    );
  },

  listForCandidate(
    candidateId: string,
    params?: { page?: number; page_size?: number },
    signal?: AbortSignal
  ): Promise<InterviewListResponse> {
    return apiRequest<InterviewListResponse>(
      `/api/v1/candidates/${candidateId}/interviews`,
      { query: params ? { ...params } : undefined, signal }
    );
  },

  listForJob(
    jobId: string,
    params?: { page?: number; page_size?: number },
    signal?: AbortSignal
  ): Promise<InterviewListResponse> {
    return apiRequest<InterviewListResponse>(`/api/v1/jobs/${jobId}/interviews`, {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  submitFeedback(
    interviewId: string,
    payload: InterviewFeedbackCreate
  ): Promise<InterviewFeedbackRead> {
    return apiRequest<InterviewFeedbackRead>(
      `/api/v1/interviews/${interviewId}/feedback`,
      { method: "POST", body: payload }
    );
  },

  listFeedback(
    interviewId: string,
    signal?: AbortSignal
  ): Promise<InterviewFeedbackListResponse> {
    return apiRequest<InterviewFeedbackListResponse>(
      `/api/v1/interviews/${interviewId}/feedback`,
      { signal }
    );
  },

  getFeedback(
    interviewId: string,
    feedbackId: string,
    signal?: AbortSignal
  ): Promise<InterviewFeedbackRead> {
    return apiRequest<InterviewFeedbackRead>(
      `/api/v1/interviews/${interviewId}/feedback/${feedbackId}`,
      { signal }
    );
  },
};

export const analyticsApi = {
  overview(
    params?: AnalyticsDateParams,
    signal?: AbortSignal
  ): Promise<AnalyticsOverviewRead> {
    return apiRequest<AnalyticsOverviewRead>("/api/v1/analytics/overview", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  hiringFunnel(
    params?: AnalyticsDateParams,
    signal?: AbortSignal
  ): Promise<HiringFunnelRead> {
    return apiRequest<HiringFunnelRead>("/api/v1/analytics/hiring-funnel", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  jobs(
    params?: AnalyticsDateParams & {
      page?: number;
      page_size?: number;
      status?: "open" | "closed";
      search?: string;
    },
    signal?: AbortSignal
  ): Promise<JobPerformanceListResponse> {
    return apiRequest<JobPerformanceListResponse>("/api/v1/analytics/jobs", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  interviews(
    params?: AnalyticsDateParams,
    signal?: AbortSignal
  ): Promise<InterviewAnalyticsRead> {
    return apiRequest<InterviewAnalyticsRead>("/api/v1/analytics/interviews", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  trends(
    params?: AnalyticsDateParams & { granularity?: AnalyticsGranularity },
    signal?: AbortSignal
  ): Promise<AnalyticsTrendsRead> {
    return apiRequest<AnalyticsTrendsRead>("/api/v1/analytics/trends", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },
};

export const templatesApi = {
  list(
    params?: TemplateListParams,
    signal?: AbortSignal
  ): Promise<TemplateListResponse> {
    return apiRequest<TemplateListResponse>("/api/v1/templates", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  get(templateId: string, signal?: AbortSignal): Promise<TemplateRead> {
    return apiRequest<TemplateRead>(`/api/v1/templates/${templateId}`, {
      signal,
    });
  },

  create(payload: TemplateCreate): Promise<TemplateRead> {
    return apiRequest<TemplateRead>("/api/v1/templates", {
      method: "POST",
      body: payload,
    });
  },

  update(
    templateId: string,
    payload: TemplateUpdate
  ): Promise<TemplateRead> {
    return apiRequest<TemplateRead>(`/api/v1/templates/${templateId}`, {
      method: "PATCH",
      body: payload,
    });
  },

  duplicate(templateId: string): Promise<TemplateRead> {
    return apiRequest<TemplateRead>(
      `/api/v1/templates/${templateId}/duplicate`,
      { method: "POST" }
    );
  },

  delete(templateId: string): Promise<void> {
    return apiRequest<void>(`/api/v1/templates/${templateId}`, {
      method: "DELETE",
    });
  },

  render(
    templateId: string,
    payload: TemplateRenderRequest
  ): Promise<TemplateRenderResponse> {
    return apiRequest<TemplateRenderResponse>(
      `/api/v1/templates/${templateId}/render`,
      { method: "POST", body: payload }
    );
  },
};

export const notificationsApi = {
  list(
    params?: NotificationListParams,
    signal?: AbortSignal
  ): Promise<NotificationListResponse> {
    return apiRequest<NotificationListResponse>("/api/v1/notifications", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },

  unreadCount(signal?: AbortSignal): Promise<NotificationUnreadCountResponse> {
    return apiRequest<NotificationUnreadCountResponse>(
      "/api/v1/notifications/unread-count",
      { signal }
    );
  },

  get(notificationId: string, signal?: AbortSignal): Promise<NotificationRead> {
    return apiRequest<NotificationRead>(
      `/api/v1/notifications/${notificationId}`,
      { signal }
    );
  },

  markRead(notificationId: string): Promise<NotificationRead> {
    return apiRequest<NotificationRead>(
      `/api/v1/notifications/${notificationId}/read`,
      { method: "PATCH" }
    );
  },

  markAllRead(): Promise<NotificationMarkAllReadResponse> {
    return apiRequest<NotificationMarkAllReadResponse>(
      "/api/v1/notifications/read-all",
      { method: "PATCH" }
    );
  },

  delete(notificationId: string): Promise<void> {
    return apiRequest<void>(`/api/v1/notifications/${notificationId}`, {
      method: "DELETE",
    });
  },

  clearAll(): Promise<void> {
    return apiRequest<void>("/api/v1/notifications", {
      method: "DELETE",
    });
  },
};

export const auditLogsApi = {
  list(
    params?: AuditLogListParams,
    signal?: AbortSignal
  ): Promise<AuditLogListResponse> {
    return apiRequest<AuditLogListResponse>("/api/v1/audit-logs", {
      query: params ? { ...params } : undefined,
      signal,
    });
  },
};
