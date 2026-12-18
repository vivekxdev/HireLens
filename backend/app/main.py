import logging

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse

from app.api.routes import auth, users
from app.api.v1.endpoints import jobs, resumes
from app.services.job_service import JobNotFoundError, JobValidationError
from app.services.resume_service import (
    ResumeNotFoundError,
    ResumeUploadError,
    UploadBatchNotFoundError,
)

logger = logging.getLogger(__name__)

app = FastAPI(title="HireLens API")

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(jobs.router, prefix="/api/v1")
app.include_router(resumes.router, prefix="/api/v1")


@app.exception_handler(JobNotFoundError)
async def job_not_found_handler(
    request: Request, exc: JobNotFoundError
) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_404_NOT_FOUND,
        content={"detail": str(exc) or "Job not found"},
    )


@app.exception_handler(JobValidationError)
async def job_validation_handler(
    request: Request, exc: JobValidationError
) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": str(exc) or "Invalid job data"},
    )


@app.exception_handler(ResumeNotFoundError)
async def resume_not_found_handler(
    request: Request, exc: ResumeNotFoundError
) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_404_NOT_FOUND,
        content={"detail": str(exc) or "Resume not found"},
    )


@app.exception_handler(UploadBatchNotFoundError)
async def upload_batch_not_found_handler(
    request: Request, exc: UploadBatchNotFoundError
) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_404_NOT_FOUND,
        content={"detail": str(exc) or "Upload batch not found"},
    )


@app.exception_handler(ResumeUploadError)
async def resume_upload_handler(
    request: Request, exc: ResumeUploadError
) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": str(exc) or "Invalid resume upload"},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(
    request: Request, exc: Exception
) -> JSONResponse:
    logger.exception(
        "Unhandled error while processing %s %s", request.method, request.url.path
    )
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "Internal server error"},
    )


@app.get("/health", tags=["health"])
def health() -> dict[str, str]:
    return {"status": "ok"}
