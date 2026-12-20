import logging

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.routes import auth, users
from app.api.v1.endpoints import (
    candidates,
    jobs,
    matches,
    recruiter_workflow,
    resumes,
)
from app.core.config import Settings, get_settings
from app.services.candidate_service import CandidateNotFoundError
from app.services.job_service import JobNotFoundError, JobValidationError
from app.services.recruiter_workflow_service import WorkflowValidationError
from app.services.resume_service import (
    ResumeNotFoundError,
    ResumeUploadError,
    UploadBatchNotFoundError,
)

logger = logging.getLogger(__name__)

CORS_ALLOWED_METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
CORS_ALLOWED_HEADERS = ("Authorization", "Content-Type")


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
    application = FastAPI(title="HireLens API")
    application.add_middleware(
        CORSMiddleware,
        allow_origins=_create_cors_origins(app_settings),
        allow_credentials=True,
        allow_methods=CORS_ALLOWED_METHODS,
        allow_headers=CORS_ALLOWED_HEADERS,
    )
    application.add_middleware(_CorsCredentialsGuardMiddleware)

    application.include_router(auth.router)
    application.include_router(users.router)
    application.include_router(jobs.router, prefix="/api/v1")
    application.include_router(resumes.router, prefix="/api/v1")
    application.include_router(candidates.router, prefix="/api/v1")
    application.include_router(matches.router, prefix="/api/v1")
    application.include_router(recruiter_workflow.router, prefix="/api/v1")
    _register_exception_handlers(application)

    @application.get("/health", tags=["health"])
    def health() -> dict[str, str]:
        return {"status": "ok"}

    return application


app = create_app()
