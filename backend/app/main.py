import logging

from fastapi import Depends, FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.routes import auth, users
from app.db.session import get_db
from app.api.v1.endpoints import (
    analytics,
    audit_logs,
    candidates,
    interviews,
    jobs,
    matches,
    notifications,
    recruiter_workflow,
    resumes,
    templates,
)
from app.core.config import Settings, get_settings
from app.services.analytics_service import AnalyticsValidationError
from app.services.auth_rate_limit_service import RateLimitExceededError
from app.services.candidate_service import CandidateNotFoundError
from app.services.email_service import EmailDeliveryError
from app.services.template_service import (
    TemplateNotFoundError,
    TemplateValidationError,
)
from app.services.interview_service import (
    InterviewFeedbackConflictError,
    InterviewNotFoundError,
    InterviewValidationError,
)
from app.services.job_service import JobNotFoundError, JobValidationError
from app.services.notification_service import NotificationNotFoundError
from app.services.recruiter_workflow_service import WorkflowValidationError
from app.services.resume_service import (
    ResumeNotFoundError,
    ResumeUploadError,
    UploadBatchNotFoundError,
)

logger = logging.getLogger(__name__)

CORS_ALLOWED_METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
CORS_ALLOWED_HEADERS = ("Authorization", "Content-Type")


class _SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp, *, app_env: str, trusted_proxies: list[str]) -> None:
        self.app = app
        self.is_production = app_env == "production"
        self.trusted_proxies = tuple(trusted_proxies)

    def _is_https_request(self, scope: Scope) -> bool:
        if scope.get("scheme") == "https":
            return True
        if not self.trusted_proxies:
            return False
        client = scope.get("client")
        peer_host = client[0] if client else ""
        if not peer_host:
            return False
        from app.services.auth_rate_limit_service import _is_trusted_proxy

        if not _is_trusted_proxy(peer_host, self.trusted_proxies):
            return False
        for name, value in scope.get("headers", []):
            if name.lower() == b"x-forwarded-proto":
                proto = value.decode("latin-1").split(",", 1)[0].strip().lower()
                return proto == "https"
        return False

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        is_auth_path = path == "/auth" or path.startswith("/auth/")
        is_docs_path = path in ("/docs", "/docs/oauth2-redirect", "/redoc", "/openapi.json")
        send_hsts = self.is_production and self._is_https_request(scope)

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                raw_headers = list(message.get("headers", []))
                existing = {name.lower() for name, _ in raw_headers}

                def set_if_missing(name: bytes, value: bytes) -> None:
                    if name.lower() not in existing:
                        raw_headers.append((name, value))
                        existing.add(name.lower())

                set_if_missing(b"x-content-type-options", b"nosniff")
                set_if_missing(b"x-frame-options", b"DENY")
                set_if_missing(
                    b"referrer-policy", b"strict-origin-when-cross-origin"
                )
                set_if_missing(
                    b"permissions-policy",
                    b"camera=(), microphone=(), geolocation=()",
                )
                if not is_docs_path:
                    set_if_missing(
                        b"content-security-policy",
                        b"default-src 'none'; frame-ancestors 'none'",
                    )
                if is_auth_path:
                    raw_headers = [
                        (name, value)
                        for name, value in raw_headers
                        if name.lower() != b"cache-control"
                    ]
                    raw_headers.append((b"cache-control", b"no-store"))
                if send_hsts:
                    set_if_missing(
                        b"strict-transport-security",
                        b"max-age=31536000; includeSubDomains",
                    )
                message = {**message, "headers": raw_headers}
            await send(message)

        await self.app(scope, receive, send_with_headers)


class _CorsCredentialsGuardMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_guarded(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                has_allow_origin = any(
                    name.lower() == b"access-control-allow-origin"
                    for name, _ in headers
                )
                if not has_allow_origin:
                    headers = [
                        (name, value)
                        for name, value in headers
                        if name.lower() != b"access-control-allow-credentials"
                    ]
                    message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_guarded)


def _create_cors_origins(settings: Settings) -> list[str]:
    origins = list(settings.cors_origins)
    if any("*" in origin for origin in origins):
        raise ValueError(
            "Wildcard CORS origins are not allowed when credentials are enabled"
        )
    return origins


def _register_exception_handlers(application: FastAPI) -> None:
    @application.exception_handler(JobNotFoundError)
    async def job_not_found_handler(
        request: Request, exc: JobNotFoundError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": str(exc) or "Job not found"},
        )

    @application.exception_handler(JobValidationError)
    async def job_validation_handler(
        request: Request, exc: JobValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"detail": str(exc) or "Invalid job data"},
        )

    @application.exception_handler(WorkflowValidationError)
    async def workflow_validation_handler(
        request: Request, exc: WorkflowValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"detail": str(exc) or "Invalid candidate workflow transition"},
        )

    @application.exception_handler(InterviewNotFoundError)
    async def interview_not_found_handler(
        request: Request, exc: InterviewNotFoundError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": str(exc) or "Interview not found"},
        )

    @application.exception_handler(InterviewValidationError)
    async def interview_validation_handler(
        request: Request, exc: InterviewValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"detail": str(exc) or "Invalid interview request"},
        )

    @application.exception_handler(AnalyticsValidationError)
    async def analytics_validation_handler(
        request: Request, exc: AnalyticsValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"detail": str(exc) or "Invalid analytics query parameters"},
        )

    @application.exception_handler(TemplateNotFoundError)
    async def template_not_found_handler(
        request: Request, exc: TemplateNotFoundError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": str(exc) or "Template not found"},
        )

    @application.exception_handler(TemplateValidationError)
    async def template_validation_handler(
        request: Request, exc: TemplateValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"detail": str(exc) or "Invalid template data"},
        )

    @application.exception_handler(NotificationNotFoundError)
    async def notification_not_found_handler(
        request: Request, exc: NotificationNotFoundError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": str(exc) or "Notification not found"},
        )

    @application.exception_handler(InterviewFeedbackConflictError)
    async def interview_feedback_conflict_handler(
        request: Request, exc: InterviewFeedbackConflictError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={"detail": str(exc) or "Feedback already submitted"},
        )

    @application.exception_handler(CandidateNotFoundError)
    async def candidate_not_found_handler(
        request: Request, exc: CandidateNotFoundError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": str(exc) or "Candidate not found"},
        )

    @application.exception_handler(ResumeNotFoundError)
    async def resume_not_found_handler(
        request: Request, exc: ResumeNotFoundError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": str(exc) or "Resume not found"},
        )

    @application.exception_handler(UploadBatchNotFoundError)
    async def upload_batch_not_found_handler(
        request: Request, exc: UploadBatchNotFoundError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": str(exc) or "Upload batch not found"},
        )

    @application.exception_handler(ResumeUploadError)
    async def resume_upload_handler(
        request: Request, exc: ResumeUploadError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={"detail": str(exc) or "Invalid resume upload"},
        )

    @application.exception_handler(RateLimitExceededError)
    async def rate_limit_handler(
        request: Request, exc: RateLimitExceededError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content={"detail": exc.detail},
            headers={"Retry-After": str(exc.retry_after_seconds)},
        )

    @application.exception_handler(EmailDeliveryError)
    async def email_delivery_handler(
        request: Request, exc: EmailDeliveryError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "detail": str(exc)
                or "Unable to send verification email right now. Please try again later."
            },
        )

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(
        request: Request, exc: Exception
    ) -> JSONResponse:
        logger.exception(
            "Unhandled error while processing %s %s",
            request.method,
            request.url.path,
        )
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": "Internal server error"},
        )


def create_app(settings: Settings | None = None) -> FastAPI:
    app_settings = settings if settings is not None else get_settings()
    is_production = app_settings.app_env == "production"
    application = FastAPI(
        title="HireLens API",
        docs_url=None if is_production else "/docs",
        redoc_url=None if is_production else "/redoc",
        openapi_url=None if is_production else "/openapi.json",
    )
    if app_settings.trusted_hosts:
        application.add_middleware(
            TrustedHostMiddleware,
            allowed_hosts=list(app_settings.trusted_hosts),
        )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=_create_cors_origins(app_settings),
        allow_credentials=True,
        allow_methods=CORS_ALLOWED_METHODS,
        allow_headers=CORS_ALLOWED_HEADERS,
    )
    application.add_middleware(_CorsCredentialsGuardMiddleware)
    application.add_middleware(
        _SecurityHeadersMiddleware,
        app_env=app_settings.app_env,
        trusted_proxies=app_settings.trusted_proxies,
    )

    application.include_router(auth.router)
    application.include_router(users.router)
    application.include_router(jobs.router, prefix="/api/v1")
    application.include_router(resumes.router, prefix="/api/v1")
    application.include_router(candidates.router, prefix="/api/v1")
    application.include_router(matches.router, prefix="/api/v1")
    application.include_router(recruiter_workflow.router, prefix="/api/v1")
    application.include_router(interviews.router, prefix="/api/v1")
    application.include_router(analytics.router, prefix="/api/v1")
    application.include_router(templates.router, prefix="/api/v1")
    application.include_router(notifications.router, prefix="/api/v1")
    application.include_router(audit_logs.router, prefix="/api/v1")
    _register_exception_handlers(application)

    @application.get("/health", tags=["health"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    def _check_redis_ready() -> bool:
        import redis

        client = None
        try:
            client = redis.from_url(
                app_settings.redis_url,
                socket_connect_timeout=2,
                socket_timeout=2,
            )
            return bool(client.ping())
        except Exception:
            logger.warning("Readiness check failed: redis unreachable")
            return False
        finally:
            if client is not None:
                try:
                    client.close()
                except Exception:
                    pass

    @application.get("/health/ready", tags=["health"])
    def readiness(db: Session = Depends(get_db)) -> JSONResponse:
        db_ok = True
        try:
            db.execute(text("SELECT 1"))
        except Exception:
            db_ok = False
            logger.exception("Readiness check failed: database unreachable")

        redis_ok = _check_redis_ready()
        if not db_ok or not redis_ok:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={
                    "status": "degraded",
                    "database": "ok" if db_ok else "unavailable",
                    "redis": "ok" if redis_ok else "unavailable",
                },
            )
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={"status": "ok", "database": "ok", "redis": "ok"},
        )

    return application


app = create_app()
