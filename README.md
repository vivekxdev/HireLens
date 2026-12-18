# HireLens

AI resume screening and hiring platform. Current foundation:

- PostgreSQL 16 with pgvector (`pgvector/pgvector:pg16`) and Redis in Docker Compose.
- SQLAlchemy models and Alembic migrations for `organizations`, `users`, `jobs`, `job_requirements`, `candidates`, `resumes`, `upload_batches`, and `resume_extractions`.
- Auth API (`/health`, `/auth/register`, `/auth/login`, `/auth/me`, `/users`) with JWT authentication and admin/recruiter role checks.
- Multi-tenant Jobs CRUD API (`/api/v1/jobs`) with skill requirements, filtering, pagination, and soft archive; no frontend yet.
- Bulk resume upload and PDF processing API (`/api/v1`, Task 5): multi-file PDF uploads per job, signature/size/count validation, org-scoped local storage, duplicate detection, Celery background extraction through Redis, retry and failure tracking, and resume/upload-batch status APIs.
- AI resume information extraction (`/api/v1`, Task 6): PII-redacted OpenAI structured extraction with Pydantic validation, token/cost metadata, attempt history, Celery retries, and an organization-scoped extraction lookup API.

## Services

| Service | Image | Host address | Notes |
| --- | --- | --- | --- |
| `db` | `pgvector/pgvector:pg16` | `127.0.0.1:5433` | Database `hirelens`, user `hirelens`, password `hirelens_dev_password` by default (see `.env`). Host port 5433 avoids conflicting with a local PostgreSQL on 5432. The `vector` extension is enabled on first init. |
| `redis` | `redis:7.4-alpine` | `127.0.0.1:6379` | Append-only persistence. Celery broker for background resume processing. |
| `worker` | `hirelens-worker` (built from `backend/Dockerfile`) | none | Celery worker for `resumes.process` and `resumes.extract`. Connects to `db:5432` and `redis:6379` on the Compose network and shares `./backend/uploads` with the API. |

These credentials are for local development only, and both ports are bound to `127.0.0.1`.

Connection strings (local development, host port 5433):

- PostgreSQL: `postgresql+psycopg://hirelens:hirelens_dev_password@localhost:5433/hirelens`
- Redis: `redis://localhost:6379/0`

## Start infrastructure

Prerequisites: Docker Desktop with Docker Compose v2.

```powershell
docker compose up -d
docker compose ps
```

The first run pulls images and builds the `worker` image from `backend/Dockerfile`, so `STATUS` may show `(health: starting)` for a few seconds. When ready, all three services show `(healthy)`.

`docker compose` works without a `.env` file for the `db` and `redis` defaults because they are defined in `docker-compose.yml` (host port 5432). The worker service requires `JWT_SECRET` from `.env` (the repository-root `.env` sets `POSTGRES_PORT=5433` with matching `DATABASE_URL`/`TEST_DATABASE_URL` values so the container does not collide with a local PostgreSQL on 5432). To create a `.env` from the template when none exists:

```powershell
Copy-Item .env.example .env
# Edit .env: set POSTGRES_PORT=5433, matching DATABASE_URL/TEST_DATABASE_URL, and a unique JWT_SECRET.
docker compose up -d
```

`.env` is git-ignored and must not be overwritten once configured; `.env.example` is committed.

### Verify infrastructure

Expected `docker compose ps` (columns trimmed; all rows must end in `(healthy)`):

```text
NAME                IMAGE                    SERVICE   STATUS                    PORTS
hirelens-db-1       pgvector/pgvector:pg16   db        Up 15 seconds (healthy)   127.0.0.1:5433->5432/tcp
hirelens-redis-1    redis:7.4-alpine         redis     Up 15 seconds (healthy)   127.0.0.1:6379->6379/tcp
hirelens-worker-1   hirelens-worker          worker    Up 15 seconds (healthy)
```

Redis and Celery worker registration:

```powershell
docker compose exec redis redis-cli ping
docker compose exec worker celery -A app.workers.celery_app:celery_app inspect registered
docker compose exec worker celery -A app.workers.celery_app:celery_app inspect ping
```

Expected: `PONG`, `resumes.process` and `resumes.extract` in the registered task list, and `pong` with one node online.

pgvector extension:

```powershell
docker compose exec db psql -U hirelens -d hirelens -c "\dx"
```

Expected: a row named `vector` (version and description depend on the image tag; the current environment reports `vector` 1.0.0 with `pgvector/pgvector:pg16`).

Vector type:

```powershell
docker compose exec db psql -U hirelens -d hirelens -c "SELECT '[1,2,3]'::vector;"
```

Expected:

```text
 vector
--------
 [1,2,3]
(1 row)
```

Redis:

```powershell
docker compose exec redis redis-cli ping
```

Expected: `PONG`.

## Backend (Python 3.12)

Python **3.12** is pinned for this project. Use a 3.12 interpreter for the backend virtual environment.

Run from the repository root:

```powershell
docker compose up -d
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python --version
```

Expected: `Python 3.12.x`.

Install dependencies:

```powershell
python -m pip install --upgrade pip
pip install -r requirements-dev.txt
```

The backend loads `DATABASE_URL` from the environment or the repository-root `.env` file. Defaults match Docker Compose. The repository `.env` points `DATABASE_URL` and `TEST_DATABASE_URL` at host port 5433, matching `POSTGRES_PORT`. `.env.example` includes `DATABASE_URL` and `TEST_DATABASE_URL`; if you change `POSTGRES_PASSWORD`, `POSTGRES_DB`, or `POSTGRES_PORT`, update those URLs to match.

### Run the migration

From `backend/` with the virtual environment active and Postgres healthy:

```powershell
alembic upgrade head
alembic current
alembic check
```

Expected on a fresh database (the upgrade lines are omitted when already at head):

```text
INFO  [alembic.runtime.migration] Context impl PostgresqlImpl.
INFO  [alembic.runtime.migration] Will assume transactional DDL.
INFO  [alembic.runtime.migration] Running upgrade  -> 0001_initial_schema, initial schema
INFO  [alembic.runtime.migration] Running upgrade 0001_initial_schema -> 0002_job_details, add job detail fields and archive flag
INFO  [alembic.runtime.migration] Running upgrade 0002_job_details -> 0003_resume_uploads, add candidate, resume, and upload batch tables
INFO  [alembic.runtime.migration] Running upgrade 0003_resume_uploads -> 0004_resume_extractions, add resume extraction history table
```

`0001_initial_schema` runs `CREATE EXTENSION IF NOT EXISTS vector;` before creating tables. It is safe if the extension already exists. `0002_job_details` adds optional job detail columns (`department`, `location`, `employment_type`, `experience_min`, `experience_max`), `jobs.archived_at`, and `job_requirements.category`, plus check constraints for employment type and experience values. `0003_resume_uploads` adds `candidates`, `upload_batches`, and `resumes` with foreign keys to `organizations`, `jobs`, `users`, and `candidates`, plus status/count/hash checks, unique duplicate protection, and processing indexes. `0004_resume_extractions` adds AI extraction attempt history with status/token/cost checks and unique `(resume_id, attempt_number)`. `alembic current` should report `0004_resume_extractions (head)`, and `alembic check` should report `No new upgrade operations detected.` when the models and schema match.

### Check the tables in psql

From the repository root:

```powershell
docker compose exec db psql -U hirelens -d hirelens -c "\dt"
```

Expected:

```text
              List of relations
 Schema |      Name       | Type  |  Owner
--------+-----------------+-------+----------
 public | alembic_version | table | hirelens
 public | candidates      | table | hirelens
 public | job_requirements| table | hirelens
 public | jobs            | table | hirelens
 public | organizations   | table | hirelens
 public | resumes           | table | hirelens
 public | resume_extractions| table | hirelens
 public | upload_batches    | table | hirelens
 public | users             | table | hirelens
(9 rows)
```

Inspect the tables:

```powershell
docker compose exec db psql -U hirelens -d hirelens -c "\d organizations"
docker compose exec db psql -U hirelens -d hirelens -c "\d users"
docker compose exec db psql -U hirelens -d hirelens -c "\d jobs"
docker compose exec db psql -U hirelens -d hirelens -c "\d job_requirements"
docker compose exec db psql -U hirelens -d hirelens -c "\d candidates"
docker compose exec db psql -U hirelens -d hirelens -c "\d upload_batches"
docker compose exec db psql -U hirelens -d hirelens -c "\d resumes"
docker compose exec db psql -U hirelens -d hirelens -c "\d resume_extractions"
```

Expected key details:

- `organizations`: `id` uuid primary key, `name`, `created_at`.
- `users`: `id`, `org_id` uuid not null, unique `email`, `password_hash`, `role` with check `admin`/`recruiter`, `created_at`, `updated_at`.
- `jobs`: `id`, `org_id` not null, `created_by_user_id` nullable, `title`, `description`, optional `department`, `location`, `employment_type`, `experience_min`, `experience_max`, `status` default `'open'` with check `open`/`closed`, `is_anonymized` default false, `archived_at` nullable, `created_at`, `updated_at`. Check constraints: `ck_jobs_status_valid`, `ck_jobs_employment_type_valid`, `ck_jobs_experience_min_nonnegative`, `ck_jobs_experience_max_nonnegative`, `ck_jobs_experience_range_valid`.
- `job_requirements`: `id`, `org_id` not null, `job_id` not null, `skill`, optional `category`, `requirement_type` with check `must_have`/`nice_to_have`, `weight` with check `> 0`, unique `(job_id, skill)`.
- `candidates`: `id`, `org_id` not null, nullable `full_name`, `email`, `phone`, `created_at`, `updated_at`.
- `upload_batches`: `id`, `org_id`, `job_id`, nullable `uploaded_by_user_id`, counters `total_files`, `accepted_files`, `rejected_files`, `completed_files`, `failed_files` (all non-negative; totals consistent; progress within accepted), timestamps.
- `resume_extractions`: `id`, `org_id`, `resume_id`, `extraction_status` (`pending`/`processing`/`completed`/`failed`), nullable JSONB `structured_data`, `model_name`, `prompt_version`, nullable token counts and `estimated_cost` (`Numeric(12,6)`), `processing_duration_ms`, `attempt_number`, nullable `error_category`, timestamps; unique `(resume_id, attempt_number)`; checks enforce non-negative counters/cost/duration, completed rows have structured data, and failed rows have an error category.
- `resumes`: `id`, `org_id`, `job_id`, `candidate_id` not null, nullable `upload_batch_id`, `original_filename`, `storage_key` unique, `file_size`, `mime_type` default `application/pdf`, `sha256_hash` (64 hex chars), `processing_status` (`pending`/`processing`/`completed`/`failed`), nullable `extracted_text`, `extraction_error`, `page_count`, `processing_attempts`, `processing_token`, `processing_started_at`, `processed_at`, timestamps; unique `(org_id, job_id, sha256_hash)`.
- Foreign keys: org deletion cascades to users/jobs/requirements/candidates/resumes/upload_batches/resume_extractions; resume deletion cascades to its extractions; job deletion cascades to requirements/resumes/upload_batches; candidate deletion cascades to resumes; batch deletion sets `resumes.upload_batch_id` to null; deleting a user sets `jobs.created_by_user_id` and `upload_batches.uploaded_by_user_id` to null.
- Indexes: `ix_users_org_id`, `ix_jobs_org_id`, `ix_job_requirements_org_id`, `ix_candidates_org_id`, `ix_upload_batches_org_id`, `ix_upload_batches_job_id`, `ix_upload_batches_uploaded_by_user_id`, `ix_resumes_org_id`, `ix_resumes_job_id`, `ix_resumes_candidate_id`, `ix_resumes_upload_batch_id`, `ix_resumes_job_id_processing_status`, `ix_resume_extractions_org_id`, `ix_resume_extractions_resume_id`, `ix_resume_extractions_resume_created`.

psql formatting for check constraints and casts can differ slightly between PostgreSQL client versions; the column names, defaults, and constraint names should match.

### Run the API locally

From `backend/` with the virtual environment active and Postgres running:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

`GET http://127.0.0.1:8000/health` returns `{"status":"ok"}`. Importing or starting the API does not require an AI provider key: OpenAI is the default provider (`AI_PROVIDER=openai`), and AI extraction dispatch is skipped safely when `OPENAI_API_KEY` is unset or blank.

### Run the tests

From `backend/` with the virtual environment active. The full suite requires the Docker Postgres (`localhost:5433`) and Redis (`localhost:6379`) services from `docker compose up -d`:

```powershell
pytest --collect-only -q
pytest -v
pip check
```

Expected: `268 tests collected` (the live OpenAI smoke test is skipped unless `RUN_LIVE_AI_TESTS=1` and a key are provided). A full run should pass with the Docker infrastructure healthy; the tests reset only `hirelens_test`. When Docker is unavailable, the pure-unit subset still runs without any database:

```powershell
.\.venv\Scripts\python.exe -m pytest tests\test_ai_provider_config.py tests\test_ai_extraction_evaluation.py tests\test_ai_pii.py tests\test_ai_schema.py tests\test_pdf_extraction.py tests\test_storage.py -q
```

Expected: `76 passed`. `pip check` should report `No broken requirements found.` Database-backed API, worker, repository, and schema tests fail with connection errors when Postgres/Redis are not running.

The tests create or reuse a separate `hirelens_test` database, reset its `public` schema and `vector` extension, then run the Alembic migrations. They do not touch the `hirelens` database. The local `hirelens` Postgres user is a superuser, so it can create the test database. To override the test database URL, set `TEST_DATABASE_URL`. Test addresses use reserved-safe `.example.com` domains (for example `admin@acme.example.com`) because the pinned `email-validator==2.4.0` rejects the `.test` special-use TLD.

### Jobs API (`/api/v1/jobs`)

All job routes require a Bearer JWT from `/auth/login`. Both `admin` and `recruiter` users can manage jobs, and every query is scoped to the caller's organization from the token. Missing or invalid tokens return `401`. Request bodies must not include `org_id`, `created_by_user_id`, or `is_anonymized`; these are server-controlled, and any unknown field returns `422`. There is no unpaid salary field in this schema.

| Method | Path | Success | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/v1/jobs` | `201 Created` | Create a job with optional required/preferred skills |
| `GET` | `/api/v1/jobs` | `200 OK` | List active jobs in the caller's org (paginated) |
| `GET` | `/api/v1/jobs/{job_id}` | `200 OK` | Fetch one active job with skills |
| `PATCH` | `/api/v1/jobs/{job_id}` | `200 OK` | Partially update a job |
| `DELETE` | `/api/v1/jobs/{job_id}` | `204 No Content` | Soft-archive a job (sets `archived_at`) |

#### Request fields and validation

- `title`: required, 1-200 chars, trimmed, must not be blank.
- `description`: required, must not be blank.
- `department`: optional, up to 100 chars; `location`: optional, up to 150 chars.
- `employment_type`: optional, one of `full_time`, `part_time`, `contract`, `internship`, `temporary`.
- `experience_min` / `experience_max`: optional integers `>= 0`; `experience_max` must be `>= experience_min`.
- `status`: optional, `open` or `closed`; defaults to `open`.
- `required_skills` / `preferred_skills`: optional arrays (default `[]`) of `{ "name", "category", "weight" }`, where `name` is 1-100 chars and non-blank, `category` is optional up to 100 chars, and `weight` is an integer `>= 1` (default `1`). Skill names must be unique case-insensitively across both lists. Required skills are stored as `must_have`; preferred skills as `nice_to_have`. Responses sort each skill list alphabetically (case-insensitive).

PATCH accepts any subset of writable fields; omitted fields are unchanged. Explicit `null` clears the optional fields `department`, `location`, `employment_type`, `experience_min`, and `experience_max`. `title`, `description`, `status`, and skill lists cannot be `null`; an empty body returns `422`. Supplying a skill list replaces only that list (`[]` clears it), and duplicates are checked against the other preserved list. Validation is also re-checked against merged `experience_min`/`experience_max` values.

#### List query parameters

- `page` (`>= 1`, default `1`) and `page_size` (`1-100`, default `20`).
- `search`: optional title substring, trimmed, case-insensitive; `%` and `_` are matched literally.
- `status`: `open` or `closed`; `department`: case-insensitive exact match.
- `sort_by`: `created_at`, `updated_at`, or `title` (default `created_at`); `sort_order`: `asc` or `desc` (default `desc`). Ties are broken by job id for stable pagination.

The list response envelope is `{ "items": [...], "total", "page", "page_size", "total_pages", "has_next", "has_previous" }`. Only non-archived jobs are listed, fetched, updated, or deleted. Archived jobs and jobs from another organization return `404` with `{"detail": "Job not found"}` so cross-tenant existence is not leaked. Other errors: `422` for validation failures and `500` with `{"detail": "Internal server error"}` for unexpected failures.

#### Postman-ready examples

Login first with `POST /auth/login` (body `{"email": "admin@acme.example.com", "password": "..."}`) and set `Authorization: Bearer <access_token>` plus `Content-Type: application/json`.

Create a job:

```http
POST /api/v1/jobs
```

```json
{
  "title": "Senior Backend Engineer",
  "description": "Build and maintain HireLens APIs.",
  "department": "Engineering",
  "location": "Remote",
  "employment_type": "full_time",
  "experience_min": 3,
  "experience_max": 6,
  "status": "open",
  "required_skills": [
    { "name": "Python", "category": "language", "weight": 5 },
    { "name": "PostgreSQL", "category": "database", "weight": 4 }
  ],
  "preferred_skills": [
    { "name": "Docker", "category": "tool", "weight": 2 }
  ]
}
```

Response (`201 Created`):

```json
{
  "id": "3f0c7d38-3a7e-4a5b-9f6e-2f9e3b6c1a10",
  "org_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "created_by_user_id": "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e",
  "title": "Senior Backend Engineer",
  "description": "Build and maintain HireLens APIs.",
  "department": "Engineering",
  "location": "Remote",
  "employment_type": "full_time",
  "experience_min": 3,
  "experience_max": 6,
  "status": "open",
  "is_anonymized": false,
  "required_skills": [
    { "name": "PostgreSQL", "category": "database", "weight": 4 },
    { "name": "Python", "category": "language", "weight": 5 }
  ],
  "preferred_skills": [
    { "name": "Docker", "category": "tool", "weight": 2 }
  ],
  "created_at": "2026-12-16T10:00:00.000000Z",
  "updated_at": "2026-12-16T10:00:00.000000Z"
}
```

List jobs:

```http
GET /api/v1/jobs?page=1&page_size=20&search=python&status=open&department=Engineering&sort_by=created_at&sort_order=desc
```

Response (`200 OK`):

```json
{
  "items": [ { "id": "3f0c7d38-3a7e-4a5b-9f6e-2f9e3b6c1a10", "title": "Senior Backend Engineer" } ],
  "total": 1,
  "page": 1,
  "page_size": 20,
  "total_pages": 1,
  "has_next": false,
  "has_previous": false
}
```

Update a job (`PATCH /api/v1/jobs/3f0c7d38-3a7e-4a5b-9f6e-2f9e3b6c1a10`):

```json
{
  "title": "Staff Backend Engineer",
  "department": null,
  "required_skills": [
    { "name": "FastAPI", "category": "framework", "weight": 5 },
    { "name": "Redis", "weight": 3 }
  ]
}
```

Archive a job: `DELETE /api/v1/jobs/3f0c7d38-3a7e-4a5b-9f6e-2f9e3b6c1a10` returns `204 No Content` with an empty body. The row remains in the database with `archived_at` set and its `job_requirements` rows preserved, but it is excluded from lists and individual lookups. The PATCH example and list item are abbreviated; real responses include the full fields shown in the create response.

### Resume upload and PDF processing API (Task 5, `/api/v1`)

All resume and upload-batch routes require a Bearer JWT from `/auth/login` and an `admin` or `recruiter` role. Every query is scoped to the caller's organization from the token. Missing or invalid tokens return `401`. Jobs, resumes, and batches from another organization, or resumes for an archived job, return `404` (`Job not found`, `Resume not found`, or `Upload batch not found`) so cross-tenant existence is not leaked.

| Method | Path | Success | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/v1/jobs/{job_id}/resumes` | `201 Created` | Upload one or more PDF resumes (multipart field `files`, repeated per file) |
| `GET` | `/api/v1/jobs/{job_id}/resumes` | `200 OK` | List resumes for the job (paginated, optional `status` filter) |
| `GET` | `/api/v1/resumes/{resume_id}` | `200 OK` | Fetch one resume including `extracted_text` |
| `GET` | `/api/v1/upload-batches/{batch_id}` | `200 OK` | Fetch upload batch counters and timestamps |

Upload response shape: `{ "batch": { ... }, "results": [ { "filename", "status": "accepted" | "rejected", "resume_id", "reason" } ] }`. Missing files or exceeding the file-count limit returns `422`. Listing hides `extracted_text` and storage internals; detail includes `extracted_text` but never returns `storage_key`, `processing_token`, or `processing_attempts`.

Default upload and processing limits (configurable through environment variables in `app/core/config.py`):

| Setting | Default | Meaning |
| --- | --- | --- |
| `MAX_RESUME_FILES_PER_UPLOAD` | `20` | Maximum files in one multipart request |
| `MAX_RESUME_FILE_SIZE_BYTES` | `10485760` (10 MiB) | Maximum size per uploaded file |
| `MAX_RESUME_PAGES` | `50` | Maximum PDF pages accepted by the worker |
| `MAX_EXTRACTED_TEXT_CHARS` | `2000000` | Maximum extracted text length |
| `UPLOAD_DIR` | `backend/uploads` | Local storage root shared by API and worker |
| `STORAGE_BACKEND` | `local` | Only `local` is implemented |

#### Validation and duplicate handling

Synchronous request validation performs only cheap checks:

- Filename must exist (sanitized to its basename) and end with `.pdf` case-insensitively.
- File must be non-empty and within the size limit; the request must contain at least one and at most the configured maximum number of files.
- File bytes must begin with the `%PDF-` signature.
- SHA-256 is computed while streaming to a temporary file. A file whose hash already appears in the same request or for the same organization/job is rejected as `Duplicate resume already exists for this job`.
- Failures before persistence delete any staged file, and a database rollback deletes every file staged for the request. The database unique constraint `(org_id, job_id, sha256_hash)` is the final duplicate backstop; a conflicting file is deleted and rejected per file.

Expensive PDF parsing is deliberately deferred to the Celery worker so untrusted PDF structure is not parsed in HTTP request handlers. In the worker, `pypdf.PdfReader(strict=True)` validates the PDF; encrypted PDFs, malformed/corrupted PDFs, PDFs over the page limit, and PDFs with no extractable text (scanned/image-only) transition the resume to `failed` with an `extraction_error`, and the batch `failed_files` count is incremented. Valid unencrypted text PDFs are normalized (line endings, whitespace, control characters) and saved as `extracted_text`. OCR and AI extraction are not part of Task 5. The same PDF may be uploaded to a different job.

#### Secure local storage

Storage keys are server-generated as `resumes/{org_id}/{uuid4_hex}.pdf`; the user filename is never used in a path. `LocalFileStorage` resolves keys beneath `UPLOAD_DIR` and rejects absolute paths, empty segments, `.`/`..`, backslashes, drive/colon segments, and NUL bytes. Writes go to a temporary file in the destination directory, are flushed/fsynced, and then atomically replaced; temporary files are removed on failure. Resume bytes are never exposed through a static mount or public URL, and `storage_key` is not returned by any API. The worker reads the same `UPLOAD_DIR` as the API; in Compose this is the shared bind mount `./backend/uploads:/app/uploads`.

#### Models and migration

`alembic upgrade head` applies `0003_resume_uploads` on top of `0002_job_details`:

- `candidates`: org-scoped candidate placeholder (`full_name`, `email`, and `phone` are nullable and filled later).
- `upload_batches`: org/job-scoped batch with `uploaded_by_user_id` and counters `total_files`, `accepted_files`, `rejected_files`, `completed_files`, `failed_files`; check constraints keep counts non-negative, totals consistent, and completed+failed within accepted.
- `resumes`: org/job/candidate/batch links, file metadata (`original_filename`, `storage_key`, `file_size`, `mime_type`, `sha256_hash`), processing state (`processing_status`, `extracted_text`, `extraction_error`, `page_count`, `processing_attempts`, `processing_token`, `processing_started_at`, `processed_at`), and unique/check constraints/indexes described above.

#### Background processing workflow

1. The upload handler validates, stores files, creates `UploadBatch`, `Candidate`, and `Resume` rows with `processing_status='pending'` and `processing_attempts=0`, commits, then dispatches `resumes.process` with the resume id to Redis.
2. If enqueueing fails, the resume is marked `failed` with `Processing could not be queued` and the batch `failed_files` count is incremented.
3. The worker claims a resume with an atomic conditional `UPDATE` (`pending` -> `processing`, setting `processing_started_at`, `processing_token`, incrementing `processing_attempts`). Already completed/failed/processing resumes are skipped idempotently; a stale `processing` claim older than `RESUME_PROCESSING_STALE_SECONDS` or matching the claim token can be reclaimed.
4. On successful extraction, the resume becomes `completed` with `extracted_text`, `page_count`, and `processed_at`, and the batch `completed_files` count is incremented in the same transaction.
5. Permanent PDF validation/extraction errors mark the resume `failed` without retrying. Transient errors (for example a missing/unreadable stored file or save failure) release the claim back to `pending` and raise a retryable error; Celery retries with exponential backoff (`RESUME_PROCESSING_RETRY_BACKOFF_SECONDS * 2^(retry-1)`, capped by `RESUME_PROCESSING_RETRY_BACKOFF_MAX_SECONDS`). After `RESUME_PROCESSING_MAX_RETRIES` retries, the resume is marked `failed` with `Resume processing failed after multiple attempts`.
6. Worker time limits are `RESUME_PROCESSING_SOFT_TIME_LIMIT_SECONDS=120` and `RESUME_PROCESSING_TIME_LIMIT_SECONDS=180`.

Processing statuses: `pending`, `processing`, `completed`, `failed`.

#### Redis and Celery configuration

`REDIS_URL` defaults to `redis://localhost:6379/0`. Celery is configured in `app/workers/celery_app.py` with `broker_url=REDIS_URL`, `task_acks_late=True`, `task_reject_on_worker_lost=True`, `worker_prefetch_multiplier=1`, `task_ignore_result=True`, UTC timezone, and includes `app.workers.resume_tasks`, which registers the tasks `resumes.process` and `resumes.extract`.

Docker Compose worker (recommended, Linux container, runs independently and has no published ports):

```powershell
docker compose up -d --build worker
docker compose logs -f worker
docker compose exec worker celery -A app.workers.celery_app:celery_app inspect registered
docker compose exec worker celery -A app.workers.celery_app:celery_app inspect ping
```

The worker container connects to `db:5432` and `redis:6379` on the Compose network, runs as the non-root `appuser`, restarts with `unless-stopped`, uses two prefork workers with `--max-tasks-per-child=100`, and waits for healthy `db` and `redis`. It shares `./backend/uploads` with the API, so the API and worker must both be configured to see the same uploaded bytes (`UPLOAD_DIR` in Compose is `/app/uploads`). Run `alembic upgrade head` before starting the worker; the worker does not apply migrations.

Manual worker on Windows PowerShell (use `--pool=solo`; the prefork pool is not supported natively on Windows):

```powershell
cd C:\path\to\hirelens\backend
.\.venv\Scripts\Activate.ps1
$env:REDIS_URL = "redis://localhost:6379/0"
$env:DATABASE_URL = "postgresql+psycopg://hirelens:hirelens_dev_password@localhost:5433/hirelens"
$env:UPLOAD_DIR = (Join-Path (Get-Location) "uploads")
celery -A app.workers.celery_app:celery_app worker --pool=solo --loglevel=INFO
```

Run the same `celery inspect registered` / `inspect ping` commands in a second activated terminal to verify the manual worker. The manual worker must use the same `DATABASE_URL`, `REDIS_URL`, and `UPLOAD_DIR` as the API; Settings loads `JWT_SECRET` and other defaults from the repository-root `.env`. On Linux/macOS, omit `--pool=solo` and optionally add `--concurrency=2 --max-tasks-per-child=100`.

### AI resume extraction (Task 6, `/api/v1`)

AI extraction runs after a resume reaches `processing_status='completed'` (or is already completed). `process_resume_task` queues the Celery task `resumes.extract`. The active provider is selected by `AI_PROVIDER`, which defaults to `openai`; OpenAI is the only active provider in this milestone. Provider modules are imported lazily, so an inactive provider cannot break API or worker startup, and importing or starting the application never requires an AI API key. If the selected provider's API key (for example `OPENAI_API_KEY`) is unset or blank, dispatch is skipped without changing the completed PDF result, and the extraction API reports `not_started`. Unknown `AI_PROVIDER` values fail Settings validation with a clear error at startup. `gemini` is a recognized value but is inactive and not installed by default (`google-genai` is not in `requirements.txt`); explicitly selecting it without that optional package raises a configuration error rather than affecting the active OpenAI path. If enqueueing fails, the service records a failed extraction attempt with `error_category='enqueue_failed'` while leaving the resume completed. OCR, embeddings, semantic search, matching, scoring, ranking, and hiring recommendations are not implemented.

| Method | Path | Success | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/resumes/{resume_id}/extraction` | `200 OK` | Fetch the latest extraction attempt and structured profile |

The endpoint requires a Bearer JWT and `admin` or `recruiter` role, is scoped to the caller's organization, and returns `404` (`Resume not found`) for missing or cross-tenant resumes. It never returns raw resume text, storage keys, filenames, prompts, message payloads, API keys, or internal processing tokens. `extraction_status` is `not_started`, `pending`, `processing`, `completed`, or `failed`. Response fields are `resume_id`, `extraction_status`, nullable `structured_profile`, `model_name`, `prompt_version`, token counts, `estimated_cost`, `processing_duration_ms`, `attempt_number`, `error_category`, `processing_timestamp`, `created_at`, and `updated_at`. Corrupt stored structured data is returned as `structured_profile: null` without logging the payload. `estimated_cost` is derived from configurable token rates and provider-reported usage; it is an estimate, not actual provider billing.

#### Extraction workflow

1. The service locks the resume row, verifies it is completed and has non-blank `extracted_text`, and checks the latest attempt. A completed extraction is idempotent (`already_completed` and never overwritten); a fresh `processing` attempt returns `already_processing`; a `processing` attempt older than `AI_EXTRACTION_STALE_SECONDS` is marked failed with category `interrupted` and a new attempt is created. `(resume_id, attempt_number)` is unique and every attempt is preserved.
2. Deterministic PII separation runs before any provider call. Emails, phones, URLs, labeled or street-address lines, and detected candidate names are replaced with `[REDACTED_EMAIL]`, `[REDACTED_PHONE]`, `[REDACTED_URL]`, `[REDACTED_ADDRESS]`, and `[REDACTED_NAME]`. Contact fields captured during separation are written to the existing `Candidate.full_name`, `email`, and `phone` only when currently null; address is not persisted and original `extracted_text` is unchanged.
3. The user message is only `{"resume_text": redacted_text}` as JSON. The versioned system prompt (`resume-extraction-v1`) treats resume content as untrusted data, ignores embedded instructions, forbids tools/URL access, excludes contact/protected characteristics, and requires evidence-grounded facts with no scoring or hiring advice.
4. With the default OpenAI provider, the provider call uses `client.chat.completions.parse(...)` with `response_format=ResumeProfile`, `temperature=0`, `store=False`, the configured model and completion-token limit. `ResumeProfile` and all nested Pydantic models are strict with `extra="forbid"`. They cover professional summary, skills, work experience, education, projects, certifications, achievements, and additional professional information. They reject unknown fields, direct contact fields, protected characteristics, and evaluation fields such as scores or rankings. Malformed JSON, validation failures, refusals, content filters, and token-length finishes are classified permanently.
5. A valid profile is persisted as JSONB `structured_data` along with provider-returned model name, prompt version, token counts, estimated cost, and duration. Provider/network retryable errors (`timeout`, `rate_limit`, `connection_error`, `api_server_error`, `api_error`) are recorded as failed attempts and re-raised for Celery retry with capped exponential backoff (`AI_EXTRACTION_RETRY_BACKOFF_SECONDS * 2^(retry-1)` capped at `AI_EXTRACTION_RETRY_BACKOFF_MAX_SECONDS`). After `AI_EXTRACTION_MAX_RETRIES`, the task returns `failed`. Other provider, validation, input-size, empty-input, and configuration errors are recorded permanently without provider retry. The service never logs resume content, prompts, request payloads, provider response text, or API keys.

| Setting | Default | Meaning |
| --- | --- | --- |
| `AI_PROVIDER` | `openai` | Active provider: `openai` (default) or `gemini` (inactive, optional package not installed); unknown values fail Settings validation |
| `OPENAI_API_KEY` | unset | Server-side OpenAI key; blank disables automatic AI dispatch safely |
| `OPENAI_MODEL` | `gpt-4o-mini` | Extraction model |
| `OPENAI_TIMEOUT_SECONDS` | `30` | Provider request timeout |
| `OPENAI_MAX_RETRIES` | `2` | OpenAI SDK transport retries; Celery retries are separate |
| `OPENAI_MAX_COMPLETION_TOKENS` | `4096` | Structured completion token limit |
| `OPENAI_INPUT_COST_PER_MILLION_USD` | `0.15` | Input rate used only for cost estimation |
| `OPENAI_OUTPUT_COST_PER_MILLION_USD` | `0.60` | Output rate used only for cost estimation |
| `AI_EXTRACTION_MAX_RETRIES` | `3` | Celery retries for retryable extraction errors |
| `AI_EXTRACTION_RETRY_BACKOFF_SECONDS` | `5` | Base retry backoff |
| `AI_EXTRACTION_RETRY_BACKOFF_MAX_SECONDS` | `60` | Maximum retry backoff |
| `AI_EXTRACTION_SOFT_TIME_LIMIT_SECONDS` | `120` | Celery soft time limit for `resumes.extract` |
| `AI_EXTRACTION_TIME_LIMIT_SECONDS` | `180` | Celery hard time limit for `resumes.extract` |
| `AI_EXTRACTION_STALE_SECONDS` | `600` | Age after which a processing attempt is recoverable |
| `AI_EXTRACTION_MAX_INPUT_CHARS` | `120000` | Maximum redacted resume text characters sent to the provider |

Update rates when provider pricing changes; the defaults are local configuration, not a guarantee of current provider pricing. `.env` is git-ignored: set secrets there or in the deployment environment, never in `docker-compose.yml`, source, tests, or logs. Compose forwards `AI_PROVIDER` and the OpenAI/AI extraction settings to the `worker` service; rebuild/restart the worker after changing image code, and recreate it after changing environment values. A local Windows worker needs the same variables in its terminal or `.env` as the API. Key implementation files:

- AI implementation: `app/ai/client.py`, `app/ai/providers/` (`__init__.py` lazy provider factory, `base.py` contracts, `openai_provider.py` active provider, `gemini_provider.py` inactive optional provider), `app/ai/prompts/resume_extraction.py`, `app/ai/schemas/resume_profile.py`, `app/ai/services/pii.py`, `app/ai/services/extraction_service.py`.
- Persistence and API: `app/models/resume_extraction.py`, `app/repositories/resume_extraction_repository.py`, `app/services/resume_extraction_query_service.py`, `app/schemas/extraction.py`, migration `alembic/versions/0004_resume_extractions.py`.
- Worker integration: `app/workers/resume_tasks.py` (`resumes.extract`, `extract_resume_attempt`, `record_ai_enqueue_failure_safely`).

#### Optional live evaluation

The synthetic evaluation harness in `app/ai/evaluation.py` contains three fixed synthetic resumes (including a prompt-injection sample and synthetic `.example.com` / `555` contact data). Automated tests cover offline redaction, profile scoring/checks, and fake-provider evaluation. A live run makes real paid OpenAI requests and requires `OPENAI_API_KEY`; it prints only aggregate/case metrics and never prints resume text or keys:

```powershell
cd backend
$env:OPENAI_API_KEY = "<your server-side OpenAI key>"
.\.venv\Scripts\python.exe -m scripts.evaluate_ai_extraction
```

The optional live pytest smoke test is skipped by default and only runs when both the key and an explicit flag are set:

```powershell
$env:OPENAI_API_KEY = "<your server-side OpenAI key>"
$env:RUN_LIVE_AI_TESTS = "1"
.\.venv\Scripts\python.exe -m pytest tests\test_ai_extraction_live.py -q
```

The live harness checks schema-valid parsing, PII redaction/no PII echo, summary presence, expected-skill recall, forbidden evaluation fields, token usage, and estimated cost. It is a synthetic smoke check, not a large benchmark. The default test suite never calls the live provider.

### Downgrade and re-upgrade

```powershell
alembic downgrade base
alembic upgrade head
```

Downgrade drops the application tables (`resume_extractions`, `resumes`, `upload_batches`, `candidates`, `job_requirements`, `jobs`, `users`, `organizations`) in reverse dependency order but intentionally does not drop the `vector` extension, because extensions are database-wide and may be shared by later migrations.

## pgvector outside local Docker

`infra/postgres/init/01-enable-vector.sql` runs only when the Postgres named volume is initialized for the first time. It does not run on Neon or any managed database, and it does not re-run on an existing local volume.

The first Alembic migration also executes:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

That is what covers Neon, other managed Postgres databases, and existing local volumes. The init script is only a local convenience.

## Stop and reset

```powershell
docker compose stop      # stop containers, keep data
docker compose down      # remove containers, keep named volumes and data
docker compose down -v   # remove containers and volumes (next start re-runs the init script)
```

Redis uses append-only persistence and Postgres uses a named volume, so data survives `down` and `up`. Only `down -v` deletes it. Tests never touch the `hirelens` database.
