from __future__ import annotations

import uuid
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.endpoints import resumes as resumes_endpoint
from app.core.config import get_settings
from app.main import app
from app.models import Candidate, Resume, UploadBatch, User
from app.repositories.resume_repository import ResumeRepository
from app.services.pdf_extraction_service import PDFExtractionService
from app.services.resume_service import ResumeService, UploadedFileInput
from app.storage.local_storage import LocalFileStorage

PASSWORD = "correct-horse-battery"
JOBS_BASE = "/api/v1/jobs"
RESUMES_BASE = "/api/v1/resumes"
BATCHES_BASE = "/api/v1/upload-batches"


def _register(
    client,
    *,
    email: str = "admin@acme.example.com",
    organization_name: str = "Acme",
):
    response = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "organization_name": organization_name,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _login(client, email: str = "admin@acme.example.com") -> str:
    response = client.post(
        "/auth/login", json={"email": email, "password": PASSWORD}
    )
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _create_recruiter(
    client,
    admin_token: str,
    *,
    email: str = "recruiter@acme.example.com",
):
    response = client.post(
        "/users",
        headers=_headers(admin_token),
        json={"email": email, "password": PASSWORD, "role": "recruiter"},
    )
    assert response.status_code == 201, response.text
    return response.json(), _login(client, email)


def _create_job(client, token: str, **overrides):
    payload = {
        "title": "Backend Engineer",
        "description": "Build APIs.",
        "department": "Engineering",
        "status": "open",
        "required_skills": [{"name": "Python", "weight": 5}],
    }
    payload.update(overrides)
    response = client.post(JOBS_BASE, headers=_headers(token), json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def _upload(client, token: str | None, job_id: str, files: list[tuple[str, bytes, str]]):
    headers = _headers(token) if token is not None else {}
    return client.post(
        f"{JOBS_BASE}/{job_id}/resumes",
        headers=headers,
        files=[
            ("files", (filename, content, content_type))
            for filename, content, content_type in files
        ],
    )


def _pdf_file(make_pdf, text: str = "Candidate Name\nPython Engineer") -> bytes:
    return make_pdf([text])


def _stored_files(upload_dir: Path) -> list[Path]:
    if not upload_dir.exists():
        return []
    return [path for path in upload_dir.rglob("*") if path.is_file()]


@pytest.fixture()
def resume_env(client, db_session, tmp_path: Path, test_engine):
    base_settings = get_settings()
    settings = base_settings.model_copy(
        update={
            "upload_dir": tmp_path / "uploads",
            "max_resume_file_size_bytes": 100_000,
            "max_resume_files_per_upload": 3,
            "max_resume_pages": 3,
            "max_extracted_text_chars": 1000,
        }
    )
    env = SimpleNamespace(
        settings=settings,
        upload_dir=tmp_path / "uploads",
        dispatched=[],
        engine=test_engine,
        on_dispatch=None,
    )

    def dispatcher(resume_id: uuid.UUID) -> None:
        env.dispatched.append(resume_id)
        if env.on_dispatch is not None:
            env.on_dispatch(resume_id)

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[resumes_endpoint.get_task_dispatcher] = lambda: dispatcher
    try:
        yield env
    finally:
        app.dependency_overrides.pop(get_settings, None)
        app.dependency_overrides.pop(resumes_endpoint.get_task_dispatcher, None)


def test_upload_requires_authentication(client, resume_env, make_pdf):
    admin = _register(client)
    token = _login(client)
    job = _create_job(client, token)
    pdf = _pdf_file(make_pdf)

    response = _upload(client, None, job["id"], [("resume.pdf", pdf, "application/pdf")])

    assert response.status_code == 401
    assert _stored_files(resume_env.upload_dir) == []
    assert resume_env.dispatched == []
    assert admin["org_id"] == job["org_id"]


def test_recruiter_uploads_valid_pdf_and_creates_pending_records(
    client, resume_env, db_session, make_pdf
):
    admin = _register(client)
    admin_token = _login(client)
    recruiter, recruiter_token = _create_recruiter(client, admin_token)
    job = _create_job(client, recruiter_token)
    pdf = _pdf_file(make_pdf)

    response = _upload(
        client,
        recruiter_token,
        job["id"],
        [("resume.pdf", pdf, "application/pdf")],
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert set(body) == {"batch", "results"}
    batch = body["batch"]
    assert batch["org_id"] == admin["org_id"]
    assert batch["job_id"] == job["id"]
    assert batch["uploaded_by_user_id"] == recruiter["id"]
    assert batch["total_files"] == 1
    assert batch["accepted_files"] == 1
    assert batch["rejected_files"] == 0
    assert batch["completed_files"] == 0
    assert batch["failed_files"] == 0

    results = body["results"]
    assert len(results) == 1
    assert results[0]["filename"] == "resume.pdf"
    assert results[0]["status"] == "accepted"
    assert results[0]["reason"] is None
    resume_id = uuid.UUID(results[0]["resume_id"])
    assert resume_env.dispatched == [resume_id]

    with Session(resume_env.engine) as session:
        resume = session.get(Resume, resume_id)
        assert resume is not None
        assert resume.processing_status == "pending"
        assert resume.mime_type == "application/pdf"
        assert resume.original_filename == "resume.pdf"
        assert resume.file_size == len(pdf)
        assert len(resume.sha256_hash) == 64
        assert resume.extracted_text is None
        assert resume.page_count is None
        assert resume.storage_key.startswith(f"resumes/{admin['org_id']}/")
        assert resume.storage_key.endswith(".pdf")
        stored_path = resume_env.upload_dir / resume.storage_key
        assert stored_path.read_bytes() == pdf
        candidate = session.get(Candidate, resume.candidate_id)
        assert candidate is not None
        assert str(candidate.org_id) == admin["org_id"]
        assert candidate.full_name is None
        assert candidate.email is None
        assert candidate.phone is None

    detail = client.get(
        f"{RESUMES_BASE}/{resume_id}", headers=_headers(recruiter_token)
    )
    assert detail.status_code == 200, detail.text
    detail_body = detail.json()
    assert detail_body["processing_status"] == "pending"
    assert detail_body["extracted_text"] is None
    assert "storage_key" not in detail_body
    assert "processing_token" not in detail_body
    assert "processing_attempts" not in detail_body


def test_upload_mixed_valid_and_invalid_files_reports_per_file_reasons(
    client, resume_env, make_pdf
):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    resume_env.settings.max_resume_files_per_upload = 10
    valid_pdf = _pdf_file(make_pdf, "Valid Candidate")
    second_valid = _pdf_file(make_pdf, "Second Valid Candidate")
    scanned_pdf = make_pdf([None])
    encrypted_pdf = make_pdf(["Encrypted text"], password="secret")
    too_many_pages = make_pdf(["Page 1", "Page 2", "Page 3", "Page 4"])

    response = _upload(
        client,
        token,
        job["id"],
        [
            ("good.pdf", valid_pdf, "application/pdf"),
            ("notes.txt", valid_pdf, "text/plain"),
            ("broken.pdf", b"not a pdf", "application/pdf"),
            ("empty.pdf", b"", "application/pdf"),
            ("scanned.pdf", scanned_pdf, "application/pdf"),
            ("encrypted.pdf", encrypted_pdf, "application/pdf"),
            ("pages.pdf", too_many_pages, "application/pdf"),
            ("second.pdf", second_valid, "application/pdf"),
        ],
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["batch"]["total_files"] == 8
    assert body["batch"]["accepted_files"] == 5
    assert body["batch"]["rejected_files"] == 3
    results = {item["filename"]: item for item in body["results"]}
    assert results["good.pdf"]["status"] == "accepted"
    assert results["second.pdf"]["status"] == "accepted"
    assert results["scanned.pdf"]["status"] == "accepted"
    assert results["scanned.pdf"]["reason"] is None
    assert results["encrypted.pdf"]["status"] == "accepted"
    assert results["encrypted.pdf"]["resume_id"] is not None
    assert results["pages.pdf"]["status"] == "accepted"
    assert results["pages.pdf"]["resume_id"] is not None
    assert results["notes.txt"]["status"] == "rejected"
    assert results["notes.txt"]["resume_id"] is None
    assert results["notes.txt"]["reason"] == "Only PDF files are allowed"
    assert results["broken.pdf"]["reason"] == "Invalid PDF signature"
    assert results["empty.pdf"]["reason"] == "File is empty"
    assert len(resume_env.dispatched) == 5
    assert len(_stored_files(resume_env.upload_dir)) == 5


def test_upload_does_not_parse_pdf_in_request_handler(
    client, resume_env, make_pdf, monkeypatch
):
    from app.services import pdf_extraction_service

    def fail_parse(*args, **kwargs):
        raise AssertionError("PDF parsing must not run in the upload request")

    monkeypatch.setattr(pdf_extraction_service, "PdfReader", fail_parse)
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    pdf = _pdf_file(make_pdf)

    response = _upload(
        client, token, job["id"], [("resume.pdf", pdf, "application/pdf")]
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["batch"]["accepted_files"] == 1
    assert len(resume_env.dispatched) == 1
    resume_id = uuid.UUID(body["results"][0]["resume_id"])
    with Session(resume_env.engine) as session:
        resume = session.get(Resume, resume_id)
        assert resume is not None
        assert resume.processing_status == "pending"
        assert resume.page_count is None


def test_upload_rejects_duplicate_within_same_request(client, resume_env, make_pdf):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    pdf = _pdf_file(make_pdf)

    response = _upload(
        client,
        token,
        job["id"],
        [
            ("first.pdf", pdf, "application/pdf"),
            ("second.pdf", pdf, "application/pdf"),
        ],
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["batch"]["total_files"] == 2
    assert body["batch"]["accepted_files"] == 1
    assert body["batch"]["rejected_files"] == 1
    results = body["results"]
    assert results[0]["status"] == "accepted"
    assert results[1]["status"] == "rejected"
    assert results[1]["reason"] == "Duplicate resume already exists for this job"
    assert len(resume_env.dispatched) == 1
    assert len(_stored_files(resume_env.upload_dir)) == 1


def test_upload_rejects_existing_duplicate_but_allows_other_job(
    client, resume_env, make_pdf
):
    _register(client)
    token = _login(client)
    first_job = _create_job(client, token, title="First Job")
    second_job = _create_job(client, token, title="Second Job")
    pdf = _pdf_file(make_pdf)

    first = _upload(
        client, token, first_job["id"], [("resume.pdf", pdf, "application/pdf")]
    )
    assert first.status_code == 201, first.text
    duplicate = _upload(
        client, token, first_job["id"], [("resume.pdf", pdf, "application/pdf")]
    )
    assert duplicate.status_code == 201, duplicate.text
    duplicate_body = duplicate.json()
    assert duplicate_body["batch"]["accepted_files"] == 0
    assert duplicate_body["batch"]["rejected_files"] == 1
    assert duplicate_body["results"][0]["status"] == "rejected"
    assert duplicate_body["results"][0]["reason"] == (
        "Duplicate resume already exists for this job"
    )
    assert len(duplicate_body["results"]) == 1
    assert len(resume_env.dispatched) == 1
    assert len(_stored_files(resume_env.upload_dir)) == 1

    duplicate_batch = client.get(
        f"{BATCHES_BASE}/{duplicate_body['batch']['id']}", headers=_headers(token)
    )
    assert duplicate_batch.status_code == 200
    assert duplicate_batch.json()["rejected_files"] == 1

    other_job = _upload(
        client, token, second_job["id"], [("resume.pdf", pdf, "application/pdf")]
    )
    assert other_job.status_code == 201, other_job.text
    assert other_job.json()["batch"]["accepted_files"] == 1
    assert len(resume_env.dispatched) == 2
    assert len(_stored_files(resume_env.upload_dir)) == 2


def test_upload_sanitizes_filename_and_accepts_uppercase_extension(
    client, resume_env, make_pdf
):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    pdf = _pdf_file(make_pdf)

    response = _upload(
        client,
        token,
        job["id"],
        [("../../secret/CV Final.PDF", pdf, "application/pdf")],
    )

    assert response.status_code == 201, response.text
    result = response.json()["results"][0]
    assert result["status"] == "accepted"
    assert result["filename"] == "CV Final.PDF"
    with Session(resume_env.engine) as session:
        resume = session.get(Resume, uuid.UUID(result["resume_id"]))
        assert resume is not None
        assert resume.original_filename == "CV Final.PDF"
        assert resume.storage_key.startswith("resumes/")
        assert "CV" not in resume.storage_key
        assert "secret" not in resume.storage_key
    stored_files = _stored_files(resume_env.upload_dir)
    assert len(stored_files) == 1
    assert stored_files[0].is_relative_to(resume_env.upload_dir.resolve())


def test_upload_rejects_oversized_file(client, resume_env, make_pdf):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    pdf = _pdf_file(make_pdf)
    resume_env.settings.max_resume_file_size_bytes = len(pdf) - 1

    response = _upload(
        client, token, job["id"], [("big.pdf", pdf, "application/pdf")]
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["batch"]["accepted_files"] == 0
    assert body["batch"]["rejected_files"] == 1
    assert body["results"][0]["reason"] == (
        f"File exceeds the maximum allowed size of {len(pdf) - 1} bytes"
    )
    assert _stored_files(resume_env.upload_dir) == []
    assert resume_env.dispatched == []


def test_upload_rejects_too_many_files_and_missing_files(client, resume_env, make_pdf):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    pdf = _pdf_file(make_pdf)
    four_files = [
        (f"resume-{index}.pdf", pdf, "application/pdf") for index in range(4)
    ]

    too_many = _upload(client, token, job["id"], four_files)
    assert too_many.status_code == 422
    assert too_many.json()["detail"] == (
        "Too many files: maximum is 3 files per upload"
    )

    missing = client.post(
        f"{JOBS_BASE}/{job['id']}/resumes", headers=_headers(token)
    )
    assert missing.status_code == 422
    assert _stored_files(resume_env.upload_dir) == []
    assert resume_env.dispatched == []
    with Session(resume_env.engine) as session:
        assert session.scalars(select(UploadBatch)).all() == []
        assert session.scalars(select(Resume)).all() == []


def test_upload_to_archived_or_other_org_job_returns_not_found(
    client, resume_env, make_pdf
):
    _register(client, email="admin@acme.example.com", organization_name="Acme")
    acme_token = _login(client, "admin@acme.example.com")
    archived_job = _create_job(client, acme_token, title="Archived Job")
    delete_response = client.delete(
        f"{JOBS_BASE}/{archived_job['id']}", headers=_headers(acme_token)
    )
    assert delete_response.status_code == 204
    pdf = _pdf_file(make_pdf)

    archived_upload = _upload(
        client,
        acme_token,
        archived_job["id"],
        [("resume.pdf", pdf, "application/pdf")],
    )
    assert archived_upload.status_code == 404
    assert archived_upload.json()["detail"] == "Job not found"

    _register(client, email="admin@globex.example.com", organization_name="Globex")
    globex_token = _login(client, "admin@globex.example.com")
    other_job = _create_job(client, globex_token, title="Globex Job")
    cross_org = _upload(
        client,
        acme_token,
        other_job["id"],
        [("resume.pdf", pdf, "application/pdf")],
    )
    assert cross_org.status_code == 404
    assert cross_org.json()["detail"] == "Job not found"
    assert _stored_files(resume_env.upload_dir) == []
    assert resume_env.dispatched == []


def test_dispatch_happens_after_commit(client, resume_env, make_pdf):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    pdf = _pdf_file(make_pdf)
    visible_states = []

    def check_committed(resume_id: uuid.UUID) -> None:
        with Session(resume_env.engine) as session:
            resume = session.get(Resume, resume_id)
            visible_states.append(
                None if resume is None else resume.processing_status
            )

    resume_env.on_dispatch = check_committed
    response = _upload(
        client, token, job["id"], [("resume.pdf", pdf, "application/pdf")]
    )

    assert response.status_code == 201, response.text
    assert visible_states == ["pending"]


def test_enqueue_failure_marks_resume_failed_and_updates_batch(
    client, resume_env, make_pdf
):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    pdf = _pdf_file(make_pdf)

    def fail_dispatch(_resume_id: uuid.UUID) -> None:
        raise RuntimeError("broker unavailable")

    resume_env.on_dispatch = fail_dispatch
    response = _upload(
        client, token, job["id"], [("resume.pdf", pdf, "application/pdf")]
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["batch"]["accepted_files"] == 1
    assert body["batch"]["completed_files"] == 0
    assert body["batch"]["failed_files"] == 1
    resume_id = body["results"][0]["resume_id"]
    detail = client.get(f"{RESUMES_BASE}/{resume_id}", headers=_headers(token))
    assert detail.status_code == 200
    assert detail.json()["processing_status"] == "failed"
    assert detail.json()["extraction_error"] == "Processing could not be queued"


def test_list_resumes_paginates_filters_and_hides_extracted_text(
    client, resume_env, make_pdf
):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    uploaded_ids = []
    for index in range(3):
        pdf = _pdf_file(make_pdf, f"Candidate number {index}")
        response = _upload(
            client, token, job["id"], [(f"resume-{index}.pdf", pdf, "application/pdf")]
        )
        assert response.status_code == 201, response.text
        uploaded_ids.append(response.json()["results"][0]["resume_id"])

    with Session(resume_env.engine) as session:
        resume = session.get(Resume, uuid.UUID(uploaded_ids[0]))
        assert resume is not None
        resume.processing_status = "completed"
        resume.extracted_text = "Private extracted text"
        session.commit()

    first_page = client.get(
        f"{JOBS_BASE}/{job['id']}/resumes?page=1&page_size=2",
        headers=_headers(token),
    )
    assert first_page.status_code == 200, first_page.text
    page_one = first_page.json()
    assert page_one["total"] == 3
    assert page_one["page"] == 1
    assert page_one["page_size"] == 2
    assert page_one["total_pages"] == 2
    assert page_one["has_next"] is True
    assert page_one["has_previous"] is False
    assert len(page_one["items"]) == 2
    assert all("extracted_text" not in item for item in page_one["items"])
    assert all("storage_key" not in item for item in page_one["items"])

    second_page = client.get(
        f"{JOBS_BASE}/{job['id']}/resumes?page=2&page_size=2",
        headers=_headers(token),
    )
    assert second_page.status_code == 200
    page_two = second_page.json()
    assert len(page_two["items"]) == 1
    assert page_two["total_pages"] == 2
    assert page_two["has_next"] is False
    assert page_two["has_previous"] is True
    seen_ids = {item["id"] for item in page_one["items"] + page_two["items"]}
    assert seen_ids == set(uploaded_ids)

    completed = client.get(
        f"{JOBS_BASE}/{job['id']}/resumes?status=completed",
        headers=_headers(token),
    )
    assert completed.status_code == 200
    completed_body = completed.json()
    assert completed_body["total"] == 1
    assert completed_body["items"][0]["id"] == uploaded_ids[0]
    assert "extracted_text" not in completed_body["items"][0]

    empty = client.get(
        f"{JOBS_BASE}/{job['id']}/resumes?status=failed", headers=_headers(token)
    )
    assert empty.status_code == 200
    assert empty.json()["total"] == 0
    assert empty.json()["items"] == []
    assert empty.json()["total_pages"] == 0

    invalid_status = client.get(
        f"{JOBS_BASE}/{job['id']}/resumes?status=unknown", headers=_headers(token)
    )
    assert invalid_status.status_code == 422


def test_detail_endpoints_enforce_tenant_isolation(client, resume_env, make_pdf):
    acme = _register(client, email="admin@acme.example.com", organization_name="Acme")
    acme_token = _login(client, "admin@acme.example.com")
    job = _create_job(client, acme_token)
    pdf = _pdf_file(make_pdf)
    upload = _upload(
        client, acme_token, job["id"], [("resume.pdf", pdf, "application/pdf")]
    )
    assert upload.status_code == 201, upload.text
    body = upload.json()
    resume_id = body["results"][0]["resume_id"]
    batch_id = body["batch"]["id"]

    with Session(resume_env.engine) as session:
        resume = session.get(Resume, uuid.UUID(resume_id))
        assert resume is not None
        resume.processing_status = "completed"
        resume.extracted_text = "Visible to owning organization"
        session.commit()

    detail = client.get(f"{RESUMES_BASE}/{resume_id}", headers=_headers(acme_token))
    assert detail.status_code == 200
    assert detail.json()["extracted_text"] == "Visible to owning organization"
    assert "storage_key" not in detail.json()

    batch = client.get(f"{BATCHES_BASE}/{batch_id}", headers=_headers(acme_token))
    assert batch.status_code == 200
    assert batch.json()["id"] == batch_id
    assert batch.json()["org_id"] == acme["org_id"]

    _register(client, email="admin@globex.example.com", organization_name="Globex")
    globex_token = _login(client, "admin@globex.example.com")

    for path in (
        f"{RESUMES_BASE}/{resume_id}",
        f"{BATCHES_BASE}/{batch_id}",
        f"{JOBS_BASE}/{job['id']}/resumes",
    ):
        response = client.get(path, headers=_headers(globex_token))
        assert response.status_code == 404, (path, response.text)

    assert client.get(
        f"{RESUMES_BASE}/{resume_id}", headers=_headers(acme_token)
    ).status_code == 200
    assert client.get(
        f"{RESUMES_BASE}/{uuid.uuid4()}", headers=_headers(acme_token)
    ).json()["detail"] == "Resume not found"
    assert client.get(
        f"{BATCHES_BASE}/{uuid.uuid4()}", headers=_headers(acme_token)
    ).json()["detail"] == "Upload batch not found"
    assert client.get(
        f"{JOBS_BASE}/{uuid.uuid4()}/resumes", headers=_headers(acme_token)
    ).json()["detail"] == "Job not found"

    for path in (
        f"{RESUMES_BASE}/{resume_id}",
        f"{BATCHES_BASE}/{batch_id}",
        f"{JOBS_BASE}/{job['id']}/resumes",
    ):
        assert client.get(path).status_code == 401


def test_database_failure_rolls_back_and_cleans_staged_files(
    client, resume_env, make_pdf, monkeypatch, tmp_path: Path
):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    pdf = _pdf_file(make_pdf)
    storage = LocalFileStorage(tmp_path / "direct_uploads")
    dispatched = []

    with Session(resume_env.engine) as session:
        user = session.scalar(
            select(User).where(User.email == "admin@acme.example.com")
        )
        assert user is not None
        service = ResumeService(
            ResumeRepository(session),
            storage=storage,
            extractor=PDFExtractionService(),
            settings=resume_env.settings,
            dispatch=dispatched.append,
        )

        def fail_commit(_self) -> None:
            raise RuntimeError("simulated database failure")

        monkeypatch.setattr(ResumeRepository, "commit", fail_commit)
        with pytest.raises(RuntimeError, match="simulated database failure"):
            service.upload_resumes(
                current_user=user,
                job_id=uuid.UUID(job["id"]),
                files=[
                    UploadedFileInput(
                        filename="resume.pdf", file=BytesIO(pdf)
                    )
                ],
            )

    assert dispatched == []
    assert _stored_files(tmp_path / "direct_uploads") == []
    with Session(resume_env.engine) as verify_session:
        assert verify_session.scalars(select(Resume)).all() == []
        assert verify_session.scalars(select(UploadBatch)).all() == []
        assert verify_session.scalars(select(Candidate)).all() == []


def test_list_archived_job_resumes_returns_not_found(client, resume_env, make_pdf):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)
    pdf = _pdf_file(make_pdf)
    assert _upload(
        client, token, job["id"], [("resume.pdf", pdf, "application/pdf")]
    ).status_code == 201
    assert client.delete(
        f"{JOBS_BASE}/{job['id']}", headers=_headers(token)
    ).status_code == 204

    response = client.get(
        f"{JOBS_BASE}/{job['id']}/resumes", headers=_headers(token)
    )
    assert response.status_code == 404
    assert response.json()["detail"] == "Job not found"
    upload = _upload(
        client, token, job["id"], [("another.pdf", make_pdf(["Another"]), "application/pdf")]
    )
    assert upload.status_code == 404
    assert upload.json()["detail"] == "Job not found"
