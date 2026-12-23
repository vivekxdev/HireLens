# HireLens

AI resume screening and hiring platform. Current foundation:

- PostgreSQL 16 with pgvector (`pgvector/pgvector:pg16`) and Redis in Docker Compose.
- SQLAlchemy models and Alembic migrations for `organizations`, `users`, `jobs`, `job_requirements`, `candidates`, `resumes`, `upload_batches`, `resume_extractions`, `candidate_applications`, and `candidate_application_history`.
- Auth API (`/health`, `/auth/register`, `/auth/login`, `/auth/me`, `/users`) with JWT authentication and admin/recruiter role checks.
- Multi-tenant Jobs CRUD API (`/api/v1/jobs`) with skill requirements, filtering, pagination, and soft archive; no frontend yet.
- Bulk resume upload and PDF processing API (`/api/v1`, Task 5): multi-file PDF uploads per job, signature/size/count validation, org-scoped local storage, duplicate detection, Celery background extraction through Redis, retry and failure tracking, and resume/upload-batch status APIs.
- AI resume information extraction (`/api/v1`, Task 6): PII-redacted OpenAI structured extraction with Pydantic validation, token/cost metadata, attempt history, Celery retries, and an organization-scoped extraction lookup API.
- Deterministic job matching and candidate ranking API (`/api/v1/jobs/{job_id}/matches`, Phase 5): explainable configurable weighted scoring over required/preferred skills (canonical aliases plus direct/inferred evidence), documented experience, structured education minimums, and certification requirements, with per-signal evidence, readiness statuses, deterministic tie-breaks, filtering, sorting, and pagination; no LLM, embeddings, or persisted scores, and no automatic rejection.
- Recruiter workflow API (`/api/v1/jobs/{job_id}/candidates/{candidate_id}`, Phase 6): per-job candidate shortlisting, validated hiring-pipeline statuses and transitions, explicit decisions, and immutable transition history with recruiter attribution, idempotent repeated requests, optimized pagination, and concurrency-safe writes; no automatic rejection, paid AI calls, or frontend.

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
python -c "import secrets; print(secrets.token_urlsafe(48))"
docker compose up -d
```

`.env` is git-ignored and must not be overwritten once configured; `.env.example` is committed. `JWT_SECRET` is required, must be at least 32 characters long, and must not be a placeholder; startup fails validation otherwise (see [Environment configuration](#environment-configuration)).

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

OpenAI is the default and only active provider; `requirements-dev.txt` includes everything needed for it and the tests. The inactive optional Gemini provider is isolated in `requirements-gemini.txt` (`pip install -r requirements-gemini.txt`) and is not needed for normal setup or tests. `httpx2` is declared directly in `requirements.txt` rather than relied on transitively through `openai`, because it is imported directly by the optional Gemini provider and its tests.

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
INFO  [alembic.runtime.migration] Running upgrade 0004_resume_extractions -> 0005_job_credentials, add job education and certification requirements
INFO  [alembic.runtime.migration] Running upgrade 0005_job_credentials -> 0006_recruiter_workflow, add recruiter workflow applications and decision history
```

`0001_initial_schema` runs `CREATE EXTENSION IF NOT EXISTS vector;` before creating tables. It is safe if the extension already exists. `0002_job_details` adds optional job detail columns (`department`, `location`, `employment_type`, `experience_min`, `experience_max`), `jobs.archived_at`, and `job_requirements.category`, plus check constraints for employment type and experience values. `0003_resume_uploads` adds `candidates`, `upload_batches`, and `resumes` with foreign keys to `organizations`, `jobs`, `users`, and `candidates`, plus status/count/hash checks, unique duplicate protection, and processing indexes. `0004_resume_extractions` adds AI extraction attempt history with status/token/cost checks and unique `(resume_id, attempt_number)`. `0005_job_credentials` adds nullable `jobs.education_min_level` (`VARCHAR(20)`) and non-null `jobs.required_certifications` (`JSONB`, default `'[]'::jsonb`), with check constraints limiting education levels to `high_school`/`associate`/`bachelor`/`master`/`doctorate` and requiring the certifications value to be a JSON array. `0006_recruiter_workflow` adds per-job `candidate_applications` (with a `(job_id, candidate_id)` unique constraint and status checks) and append-only `candidate_application_history` (with transition checks, reason/action validation, and a non-FK `recruiter_user_id` snapshot so actor attribution survives user deletion). `alembic current` should report `0006_recruiter_workflow (head)`, and `alembic check` should report `No new upgrade operations detected.` when the models and schema match.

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
 public | alembic_version            | table | hirelens
 public | candidate_application_history | table | hirelens
 public | candidate_applications     | table | hirelens
 public | candidates                 | table | hirelens
 public | job_requirements           | table | hirelens
 public | jobs                       | table | hirelens
 public | organizations              | table | hirelens
 public | resumes                    | table | hirelens
 public | resume_extractions         | table | hirelens
 public | upload_batches             | table | hirelens
 public | users                      | table | hirelens
(11 rows)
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
docker compose exec db psql -U hirelens -d hirelens -c "\d candidate_applications"
docker compose exec db psql -U hirelens -d hirelens -c "\d candidate_application_history"
```

Expected key details:

- `organizations`: `id` uuid primary key, `name`, `created_at`.
- `users`: `id`, `org_id` uuid not null, unique `email`, `password_hash`, `role` with check `admin`/`recruiter`, `created_at`, `updated_at`.
- `jobs`: `id`, `org_id` not null, `created_by_user_id` nullable, `title`, `description`, optional `department`, `location`, `employment_type`, `experience_min`, `experience_max`, nullable `education_min_level` (`VARCHAR(20)`), non-null `required_certifications` (`JSONB`, default `'[]'::jsonb`), `status` default `'open'` with check `open`/`closed`, `is_anonymized` default false, `archived_at` nullable, `created_at`, `updated_at`. Check constraints: `ck_jobs_status_valid`, `ck_jobs_employment_type_valid`, `ck_jobs_experience_min_nonnegative`, `ck_jobs_experience_max_nonnegative`, `ck_jobs_experience_range_valid`, `ck_jobs_education_min_level_valid`, `ck_jobs_required_certifications_is_array`.
- `job_requirements`: `id`, `org_id` not null, `job_id` not null, `skill`, optional `category`, `requirement_type` with check `must_have`/`nice_to_have`, `weight` with check `> 0`, unique `(job_id, skill)`.
- `candidates`: `id`, `org_id` not null, nullable `full_name`, `email`, `phone`, `created_at`, `updated_at`.
- `upload_batches`: `id`, `org_id`, `job_id`, nullable `uploaded_by_user_id`, counters `total_files`, `accepted_files`, `rejected_files`, `completed_files`, `failed_files` (all non-negative; totals consistent; progress within accepted), timestamps.
- `resume_extractions`: `id`, `org_id`, `resume_id`, `extraction_status` (`pending`/`processing`/`completed`/`failed`), nullable JSONB `structured_data`, `model_name`, `prompt_version`, nullable token counts and `estimated_cost` (`Numeric(12,6)`), `processing_duration_ms`, `attempt_number`, nullable `error_category`, timestamps; unique `(resume_id, attempt_number)`; checks enforce non-negative counters/cost/duration, completed rows have structured data, and failed rows have an error category.
- `resumes`: `id`, `org_id`, `job_id`, `candidate_id` not null, nullable `upload_batch_id`, `original_filename`, `storage_key` unique, `file_size`, `mime_type` default `application/pdf`, `sha256_hash` (64 hex chars), `processing_status` (`pending`/`processing`/`completed`/`failed`), nullable `extracted_text`, `extraction_error`, `page_count`, `processing_attempts`, `processing_token`, `processing_started_at`, `processed_at`, timestamps; unique `(org_id, job_id, sha256_hash)`.
- `candidate_applications`: `id`, `org_id`, `job_id`, `candidate_id` (all not null), `status` (`new`/`shortlisted`/`interview`/`selected`/`hired`/`rejected`/`withdrawn`, default `new`), `created_at`, `updated_at`; unique `(job_id, candidate_id)` and status check.
- `candidate_application_history`: `id`, `org_id`, `job_id`, `candidate_id`, `previous_status`, `new_status`, `action` (`shortlist_added`/`shortlist_removed`/`status_updated`/`move_to_interview`/`select`/`reject`/`hire`/`withdraw`), nullable `reason` (up to 1000 chars), immutable `recruiter_user_id` (not null, no foreign key), `created_at`; checks enforce valid statuses/actions and `previous_status <> new_status`.
- Foreign keys: org deletion cascades to users/jobs/requirements/candidates/resumes/upload_batches/resume_extractions/candidate_applications/candidate_application_history; resume deletion cascades to its extractions; job deletion cascades to requirements/resumes/upload_batches/candidate_applications/candidate_application_history; candidate deletion cascades to resumes/candidate_applications/candidate_application_history; batch deletion sets `resumes.upload_batch_id` to null; deleting a user sets `jobs.created_by_user_id` and `upload_batches.uploaded_by_user_id` to null while leaving `candidate_application_history.recruiter_user_id` intact.
- Indexes: `ix_users_org_id`, `ix_jobs_org_id`, `ix_job_requirements_org_id`, `ix_candidates_org_id`, `ix_upload_batches_org_id`, `ix_upload_batches_job_id`, `ix_upload_batches_uploaded_by_user_id`, `ix_resumes_org_id`, `ix_resumes_job_id`, `ix_resumes_candidate_id`, `ix_resumes_upload_batch_id`, `ix_resumes_job_id_processing_status`, `ix_resume_extractions_org_id`, `ix_resume_extractions_resume_id`, `ix_resume_extractions_resume_created`, `ix_candidate_applications_org_id`, `ix_candidate_applications_job_id`, `ix_candidate_applications_candidate_id`, `ix_candidate_applications_job_status`, `ix_candidate_application_history_org_id`, `ix_candidate_application_history_job_id`, `ix_candidate_application_history_candidate_id`, `ix_candidate_application_history_recruiter_user_id`, `ix_candidate_application_history_job_candidate_created`.

psql formatting for check constraints and casts can differ slightly between PostgreSQL client versions; the column names, defaults, and constraint names should match.

### Run the API locally

From `backend/` with the virtual environment active and Postgres running:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

`GET http://127.0.0.1:8000/health` returns `{"status":"ok"}`. Importing or starting the API does not require an AI provider key: OpenAI is the default provider (`AI_PROVIDER=openai`), and AI extraction dispatch is skipped safely when `OPENAI_API_KEY` is unset or blank.

### Environment configuration

Settings load from process environment variables and the repository-root `.env` file (process environment variables take precedence). `.env.example` is the committed template; never overwrite a configured `.env` or commit real secrets.

| Variable | Required | Default / local value | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Production: yes. Local: set by `.env` to host port `5433` | `postgresql+psycopg://hirelens:hirelens_dev_password@localhost:5432/hirelens` | SQLAlchemy database URL. Host port `5433` avoids a local PostgreSQL on `5432`; keep in sync with `POSTGRES_*` if changed. |
| `TEST_DATABASE_URL` | Testing only | default uses `localhost:5432/hirelens_test`; `.env`/`.env.example` use `localhost:5433/hirelens_test` | Test database; the test suite resets only this database. |
| `JWT_SECRET` | Yes | No default | Signs JWTs. Must be at least 32 characters and not a placeholder; Settings fail clearly at startup otherwise. Generate with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Never log or commit it. |
| `JWT_EXPIRE_MINUTES` | Optional | `30` | Access-token lifetime in minutes. |
| `CORS_ORIGINS` | Optional locally; set production frontend domain(s) in production | `http://localhost:3000,http://127.0.0.1:3000` | Explicit CORS allowlist as a comma-separated list or JSON array of exact `http://`/`https://` origins. Wildcards, paths, user info, and non-HTTP(S) schemes are rejected. Credentials are enabled only for listed origins; preflight `OPTIONS` requests are handled automatically. Unapproved origins receive no CORS grant and their preflights are rejected. |
| `REDIS_URL` | Optional | `redis://localhost:6379/0` | Celery broker URL for the API/host worker. The Compose `worker` overrides it to `redis://redis:6379/0`; set a TLS URL and credentials in production as needed. |
| `UPLOAD_DIR` | Optional | `<repository>/backend/uploads` | Local storage root. Compose `worker` overrides it to `/app/uploads`. |
| `STORAGE_BACKEND` | Optional | `local` | Only `local` is implemented; unsupported values fail when storage is created. |
| `POSTGRES_USER` | Compose optional | `hirelens` | Compose DB credentials and worker URL construction. |
| `POSTGRES_PASSWORD` | Compose optional | local development default in `docker-compose.yml` | Never use the local default in production; keep `DATABASE_URL`/`TEST_DATABASE_URL` in sync. |
| `POSTGRES_DB` | Compose optional | `hirelens` | Compose database name and worker URL construction. |
| `POSTGRES_PORT` | Compose optional | Compose `5432`; local `.env`/`.env.example` `5433` | Host port mapping. Local development uses `5433` to avoid touching a local PostgreSQL on `5432`. |
| `REDIS_PORT` | Compose optional | `6379` | Host port mapping only; it does not rewrite `REDIS_URL` for a host-run API. |
| `RUN_LIVE_AI_TESTS` | Testing only | unset | Set to `1` together with `OPENAI_API_KEY` to run the paid live OpenAI smoke test. Keep unset during normal tests and in production. |

Additional optional resume processing and matching settings are documented in their sections below:

- Upload limits: `MAX_RESUME_FILE_SIZE_BYTES=10485760`, `MAX_RESUME_FILES_PER_UPLOAD=20`, `MAX_RESUME_PAGES=50`, `MAX_EXTRACTED_TEXT_CHARS=2000000`.
- Resume processing worker parity: `RESUME_PROCESSING_MAX_RETRIES=3`, `RESUME_PROCESSING_RETRY_BACKOFF_SECONDS=2`, `RESUME_PROCESSING_RETRY_BACKOFF_MAX_SECONDS=60`, `RESUME_PROCESSING_SOFT_TIME_LIMIT_SECONDS=120`, `RESUME_PROCESSING_TIME_LIMIT_SECONDS=180`. `RESUME_PROCESSING_STALE_SECONDS=600` is used by the API. Compose forwards `MAX_RESUME_PAGES`, `MAX_EXTRACTED_TEXT_CHARS`, and the five `RESUME_PROCESSING_*` worker settings with the same defaults, so root `.env` overrides reach the containerized worker; recreate the worker after changing them.
- AI extraction: `AI_PROVIDER=openai`; OpenAI settings `OPENAI_API_KEY` (unset by default), `OPENAI_MODEL=gpt-4o-mini`, `OPENAI_TIMEOUT_SECONDS=30`, `OPENAI_MAX_RETRIES=2`, `OPENAI_MAX_COMPLETION_TOKENS=4096`, `OPENAI_INPUT_COST_PER_MILLION_USD=0.15`, `OPENAI_OUTPUT_COST_PER_MILLION_USD=0.60`; worker retry/tuning settings `AI_EXTRACTION_MAX_RETRIES=3`, `AI_EXTRACTION_RETRY_BACKOFF_SECONDS=5`, `AI_EXTRACTION_RETRY_BACKOFF_MAX_SECONDS=60`, `AI_EXTRACTION_SOFT_TIME_LIMIT_SECONDS=120`, `AI_EXTRACTION_TIME_LIMIT_SECONDS=180`, `AI_EXTRACTION_STALE_SECONDS=600`, `AI_EXTRACTION_MAX_INPUT_CHARS=120000`. When `OPENAI_API_KEY` is unset or blank, automatic AI extraction dispatch is skipped safely; PDF processing, API/worker startup, and all non-AI features continue to work. `AI_TIMEOUT_SECONDS`, `AI_MAX_RETRIES`, and `GEMINI_*` apply only to the inactive optional Gemini provider, which requires `requirements-gemini.txt`; keep Gemini inactive unless explicitly opted in. Unknown `AI_PROVIDER` values fail startup.
- Matching: `MATCH_WEIGHT_REQUIRED_SKILLS=40`, `MATCH_WEIGHT_RELEVANT_EXPERIENCE=30`, `MATCH_WEIGHT_PREFERRED_SKILLS=15`, `MATCH_WEIGHT_EDUCATION=10`, `MATCH_WEIGHT_CERTIFICATIONS=5` (must sum to `100`), and `MATCH_SKILL_ALIASES={}` (JSON object).

**CORS:** local development defaults to `http://localhost:3000` and `http://127.0.0.1:3000`. For production, set `CORS_ORIGINS` to the exact deployed frontend origin(s), for example `CORS_ORIGINS=https://app.example.com`. Never use `*`; wildcard origins are rejected because credentials are enabled, and origins must be explicit `scheme://host[:port]` values without paths or trailing slashes (trailing slashes are normalized).

**Production storage:** only `STORAGE_BACKEND=local` is implemented. API and worker processes must share the same persistent `UPLOAD_DIR` (for example a durable shared volume or network filesystem mounted into both); container-local or ephemeral storage loses resumes and breaks worker PDF reads. Object storage such as S3 is not implemented. PostgreSQL must have the `vector` extension available.

### Run the tests

From `backend/` with the virtual environment active. The full suite requires the Docker Postgres (`localhost:5433`) and Redis (`localhost:6379`) services. With Docker Desktop running, start only those two from the repository root with `docker compose up -d db redis` (or `docker compose up -d` for the full stack including the worker):

```powershell
pytest --collect-only -q
pytest -v
pip check
```

Expected: `489 tests collected` (the live OpenAI smoke test is skipped unless `RUN_LIVE_AI_TESTS=1` and a key are provided). A full run should pass with the Docker infrastructure healthy (`488 passed, 1 skipped` with default settings); the tests reset only `hirelens_test`. When Docker is unavailable, the pure-unit subset still runs without any database:

```powershell
.\.venv\Scripts\python.exe -m pytest tests\test_config.py tests\test_cors.py tests\test_ai_provider_config.py tests\test_ai_extraction_evaluation.py tests\test_ai_pii.py tests\test_ai_schema.py tests\test_pdf_extraction.py tests\test_storage.py tests\test_matching_engine.py tests\test_skill_normalization.py tests\test_matching_evidence.py tests\test_matching_credentials.py tests\test_matching_benchmark.py -q
```

Expected: `212 passed`. `pip check` should report `No broken requirements found.` Database-backed API, worker, repository, and schema tests fail with connection errors when Postgres/Redis are not running.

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
- `education_min_level`: optional, one of `high_school`, `associate`, `bachelor`, `master`, `doctorate` (requires migration `0005_job_credentials`); `null` clears it on PATCH.
- `required_certifications`: optional array (default `[]`) of up to 50 certification names (requires migration `0005_job_credentials`); each name is trimmed, must be 1-150 characters and non-blank, and names must be unique case-insensitively after collapsing whitespace. Use `[]` to clear the list on PATCH; `null` is rejected.
- `status`: optional, `open` or `closed`; defaults to `open`.
- `required_skills` / `preferred_skills`: optional arrays (default `[]`) of `{ "name", "category", "weight" }`, where `name` is 1-100 chars and non-blank, `category` is optional up to 100 chars, and `weight` is an integer `>= 1` (default `1`). Skill names must be unique case-insensitively across both lists. Required skills are stored as `must_have`; preferred skills as `nice_to_have`. Responses sort each skill list alphabetically (case-insensitive).

PATCH accepts any subset of writable fields; omitted fields are unchanged. Explicit `null` clears the optional fields `department`, `location`, `employment_type`, `experience_min`, `experience_max`, and `education_min_level`. `title`, `description`, `status`, `required_certifications`, and skill lists cannot be `null` (use `[]` to clear certification or skill lists); an empty body returns `422`. Supplying a skill list replaces only that list (`[]` clears it), and duplicates are checked against the other preserved list. Validation is also re-checked against merged `experience_min`/`experience_max` values.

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
  "education_min_level": null,
  "required_certifications": [],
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

The worker container connects to `db:5432` and `redis:6379` on the Compose network, runs as the non-root `appuser`, restarts with `unless-stopped`, uses two prefork workers with `--max-tasks-per-child=100`, and waits for healthy `db` and `redis`. It shares `./backend/uploads` with the API, so the API and worker must both be configured to see the same uploaded bytes (`UPLOAD_DIR` in Compose is `/app/uploads`); in production, mount a persistent shared volume at `UPLOAD_DIR` for both processes. Compose forwards `MAX_RESUME_PAGES`, `MAX_EXTRACTED_TEXT_CHARS`, `RESUME_PROCESSING_MAX_RETRIES`, `RESUME_PROCESSING_RETRY_BACKOFF_SECONDS`, `RESUME_PROCESSING_RETRY_BACKOFF_MAX_SECONDS`, `RESUME_PROCESSING_SOFT_TIME_LIMIT_SECONDS`, and `RESUME_PROCESSING_TIME_LIMIT_SECONDS` from the repository-root `.env`, with defaults matching `app/core/config.py`; recreate the worker after changing environment values. Run `alembic upgrade head` before starting the worker; the worker does not apply migrations.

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

AI extraction runs after a resume reaches `processing_status='completed'` (or is already completed). `process_resume_task` queues the Celery task `resumes.extract`. The active provider is selected by `AI_PROVIDER`, which defaults to `openai`; OpenAI is the only active provider in this milestone. Provider modules are imported lazily, so an inactive provider cannot break API or worker startup, and importing or starting the application never requires an AI API key. If the selected provider's API key (for example `OPENAI_API_KEY`) is unset or blank, dispatch is skipped without changing the completed PDF result, and the extraction API reports `not_started`. Unknown `AI_PROVIDER` values fail Settings validation with a clear error at startup. `gemini` is a recognized value but is inactive and not installed by default: `google-genai` is declared only in the optional `requirements-gemini.txt`, not in `requirements.txt` or `requirements-dev.txt`, and `httpx2` is declared directly in `requirements.txt` instead of being relied on transitively through `openai`; explicitly selecting `gemini` without installing its optional package raises a configuration error rather than affecting the active OpenAI path. If enqueueing fails, the service records a failed extraction attempt with `error_category='enqueue_failed'` while leaving the resume completed. OCR, embeddings, semantic search, and automated hiring recommendations are not implemented. Deterministic matching and scoring is a separate Phase 5 feature described in the "Job matching API" section below and does not call any AI provider.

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
| `AI_PROVIDER` | `openai` | Active provider: `openai` (default) or `gemini` (inactive, optional `requirements-gemini.txt` package not installed by default); unknown values fail Settings validation |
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

Update rates when provider pricing changes; the defaults are local configuration, not a guarantee of current provider pricing. `.env` is git-ignored: set secrets there or in the deployment environment, never in `docker-compose.yml`, source, tests, or logs. Compose forwards `AI_PROVIDER`, the OpenAI/AI extraction settings, and the resume worker processing settings listed in [Environment configuration](#environment-configuration) to the `worker` service; rebuild/restart the worker after changing image code, and recreate it after changing environment values. A local Windows worker needs the same variables in its terminal or `.env` as the API. Key implementation files:

- AI implementation: `app/ai/client.py`, `app/ai/providers/` (`__init__.py` lazy provider factory, `base.py` contracts, `openai_provider.py` active provider, `gemini_provider.py` inactive optional provider), `app/ai/prompts/resume_extraction.py`, `app/ai/schemas/resume_profile.py`, `app/ai/services/pii.py`, `app/ai/services/extraction_service.py`. Dependencies: `requirements.txt` (active runtime plus directly declared `httpx2`), `requirements-dev.txt` (tests), and optional `requirements-gemini.txt` (`google-genai`).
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

### Candidate management API (`/api/v1/candidates`)

Candidate routes require a Bearer JWT from `/auth/login` with an `admin` or `recruiter` role. Every query is scoped to the caller's organization from the token; client-supplied `org_id` or `organization_id` parameters are ignored and cannot change scope. Missing or invalid tokens return `401`. Candidates from another organization return `404` with `{"detail": "Candidate not found"}` so cross-tenant existence is not leaked. Candidate names, emails, and phones are populated by the AI extraction contact-separation step when available; they remain `null` until then.

| Method | Path | Success | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/candidates` | `200 OK` | List candidates in the caller's org (paginated, searchable, filterable) |
| `GET` | `/api/v1/candidates/{candidate_id}` | `200 OK` | Fetch a candidate profile with resumes, jobs, and extraction details |

#### List query parameters

- `page` (`>= 1`, default `1`) and `page_size` (`1-100`, default `20`).
- `search`: optional name/email substring (case-insensitive, trimmed, max 320 chars); matches `full_name` or `email`; `%` and `_` are matched literally.
- `job_id`: optional job UUID. The job must exist in the caller's organization and not be archived; otherwise `404` with `{"detail": "Job not found"}`. Candidates with at least one resume for the job are returned once.
- `extraction_status`: optional, one of `not_started`, `pending`, `processing`, `completed`, `failed`. It matches the candidate's current extraction attempt: the most recent `resume_extractions` attempt across all of the candidate's resumes (ordered by `created_at`, `attempt_number`, then id, newest first); `not_started` means the candidate has no extraction attempts.
- `skill`: optional, trimmed, 1-100 chars. Matches case-insensitively a `skills[].name` entry in the candidate's current extraction when it is `completed`.
- `sort_by`: `created_at` (default and only accepted value); `sort_order`: `asc` or `desc` (default `desc`). Ties are broken by candidate id for stable pagination.

The list response uses the same envelope as the other list endpoints: `{ "items": [...], "total", "page", "page_size", "total_pages", "has_next", "has_previous" }`. Each summary item contains `id`, `org_id`, `full_name`, `email`, `resume_count`, `latest_resume` (`id`, `job_id`, `job_title`, `processing_status`, `uploaded_at`, `processed_at`, or `null`), `extraction_status`, deduplicated `skills` from the current completed extraction, `created_at`, and `updated_at`. Summaries intentionally omit phone numbers, raw resume text, filenames, storage keys, hashes, extraction costs/tokens, and structured profile bodies. The endpoint runs a fixed number of queries per page (count, candidates, resumes, jobs, latest extractions) independent of page size.

Example: `GET /api/v1/candidates?job_id=3f0c7d38-3a7e-4a5b-9f6e-2f9e3b6c1a10&extraction_status=completed&skill=python&search=alice&page=1&page_size=20&sort_order=desc`

```json
{
  "items": [
    {
      "id": "d1e2f3a4-b5c6-4d7e-8f90-1a2b3c4d5e6f",
      "org_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
      "full_name": "Alice Example",
      "email": "alice@example.com",
      "resume_count": 1,
      "latest_resume": {
        "id": "e2f3a4b5-c6d7-4e8f-9a0b-2c3d4e5f6a7b",
        "job_id": "3f0c7d38-3a7e-4a5b-9f6e-2f9e3b6c1a10",
        "job_title": "Senior Backend Engineer",
        "processing_status": "completed",
        "uploaded_at": "2026-12-16T10:05:00.000000Z",
        "processed_at": "2026-12-16T10:05:04.000000Z"
      },
      "extraction_status": "completed",
      "skills": ["Python", "PostgreSQL"],
      "created_at": "2026-12-16T10:05:00.000000Z",
      "updated_at": "2026-12-16T10:05:00.000000Z"
    }
  ],
  "total": 1,
  "page": 1,
  "page_size": 20,
  "total_pages": 1,
  "has_next": false,
  "has_previous": false
}
```

#### Candidate detail

`GET /api/v1/candidates/{candidate_id}` returns candidate contact fields (`id`, `org_id`, `full_name`, `email`, `phone`), `created_at`, `updated_at`, `resume_count`, current `extraction_status`, `skills`, `extracted_profile` (validated `ResumeProfile` or `null`), `jobs`, and `resumes`, in newest-first resume order:

- `jobs`: each associated job with `id`, `title`, `department`, `status`, `archived_at`, and `resume_count` for this candidate. Archived jobs remain visible here because historical resumes still reference them.
- `resumes`: `id`, `job_id`, `job_title`, `original_filename`, `file_size`, `mime_type`, `page_count`, `processing_status`, `processing_started_at`, `processed_at`, `uploaded_at`, `updated_at`, and nested `extraction` (`extraction_status`, `attempt_number`, `error_category`, `created_at`, `updated_at`, `structured_profile`). Each resume uses its own latest extraction attempt (by `attempt_number`, then `created_at`); a resume with no attempt has `extraction_status: "not_started"`.
- Top-level `extraction_status`, `skills`, and `extracted_profile` describe the candidate's current extraction attempt across all resumes, matching the list filters. When that attempt is not `completed`, `extracted_profile` is `null` and `skills` is `[]`; per-resume entries can still show an older resume's completed profile.
- Responses never include raw `extracted_text`, `storage_key`, `sha256_hash`, `processing_token`, `processing_attempts`, prompt text/versions, model names, token counts, or estimated costs. Corrupt stored structured data is returned as `null` without logging the payload.

Example: `GET /api/v1/candidates/d1e2f3a4-b5c6-4d7e-8f90-1a2b3c4d5e6f`

```json
{
  "id": "d1e2f3a4-b5c6-4d7e-8f90-1a2b3c4d5e6f",
  "org_id": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "full_name": "Alice Example",
  "email": "alice@example.com",
  "phone": "+15550100",
  "created_at": "2026-12-16T10:05:00.000000Z",
  "updated_at": "2026-12-16T10:05:00.000000Z",
  "resume_count": 1,
  "extraction_status": "completed",
  "skills": ["Python", "PostgreSQL"],
  "extracted_profile": {
    "professional_summary": {
      "summary": "Backend engineer with API experience",
      "primary_technical_domain": null,
      "career_highlights": [],
      "evidence": []
    },
    "skills": [
      {"name": "Python", "category": "language", "evidence": null, "proficiency": null},
      {"name": "PostgreSQL", "category": "database", "evidence": null, "proficiency": null}
    ],
    "work_experience": [],
    "education": [],
    "projects": [],
    "certifications": [],
    "achievements": [],
    "additional_information": {
      "tools": [], "frameworks": [], "platforms": [], "languages": [], "other": []
    }
  },
  "jobs": [
    {
      "id": "3f0c7d38-3a7e-4a5b-9f6e-2f9e3b6c1a10",
      "title": "Senior Backend Engineer",
      "department": "Engineering",
      "status": "open",
      "archived_at": null,
      "resume_count": 1
    }
  ],
  "resumes": [
    {
      "id": "e2f3a4b5-c6d7-4e8f-9a0b-2c3d4e5f6a7b",
      "job_id": "3f0c7d38-3a7e-4a5b-9f6e-2f9e3b6c1a10",
      "job_title": "Senior Backend Engineer",
      "original_filename": "alice-example.pdf",
      "file_size": 48213,
      "mime_type": "application/pdf",
      "page_count": 2,
      "processing_status": "completed",
      "processing_started_at": "2026-12-16T10:05:00.000000Z",
      "processed_at": "2026-12-16T10:05:04.000000Z",
      "uploaded_at": "2026-12-16T10:05:00.000000Z",
      "updated_at": "2026-12-16T10:05:00.000000Z",
      "extraction": {
        "extraction_status": "completed",
        "attempt_number": 1,
        "error_category": null,
        "created_at": "2026-12-16T10:05:05.000000Z",
        "updated_at": "2026-12-16T10:05:07.000000Z",
        "structured_profile": {
          "professional_summary": {
            "summary": "Backend engineer with API experience",
            "primary_technical_domain": null,
            "career_highlights": [],
            "evidence": []
          },
          "skills": [
            {"name": "Python", "category": "language", "evidence": null, "proficiency": null},
            {"name": "PostgreSQL", "category": "database", "evidence": null, "proficiency": null}
          ],
          "work_experience": [],
          "education": [],
          "projects": [],
          "certifications": [],
          "achievements": [],
          "additional_information": {
            "tools": [], "frameworks": [], "platforms": [], "languages": [], "other": []
          }
        }
      }
    }
  ]
}
```

Errors: `401` for missing/invalid tokens, `403` if the role is not `admin`/`recruiter`, `404` with `{"detail": "Candidate not found"}` for missing or cross-organization candidates, `404` with `{"detail": "Job not found"}` for an invalid, archived, or cross-organization `job_id` filter, `422` for invalid query parameters or candidate ids, and `500` with `{"detail": "Internal server error"}` for unexpected failures. No new migration is required; the API reads the existing `candidates`, `resumes`, `jobs`, and `resume_extractions` tables.

### Job matching API (`/api/v1/jobs/{job_id}/matches`, Phase 5)

The Phase 5 matching engine compares a job posting with each candidate's latest valid AI-extracted `ResumeProfile` using a deterministic, explainable weighted model. It scores required and preferred skills using canonical aliases and direct or inferred evidence, documented experience, structured education minimums, and certification requirements. It makes no LLM or paid AI calls, uses no embeddings, adds no new tables, and does not reject or advance candidates automatically. Results are computed per request from `jobs`, `job_requirements`, `candidates`, `resumes`, and `resume_extractions` rows and are not persisted. Migration `0005_job_credentials` adds the `jobs.education_min_level` and `jobs.required_certifications` columns used by the Phase 5 credential signals; apply it before using those job fields on a non-test database.

| Method | Path | Success | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/jobs/{job_id}/matches` | `200 OK` | Score and list candidates with resumes on one active job |

#### Access and scope

- Requires a Bearer JWT from `/auth/login` with an `admin` or `recruiter` role (`401` for missing/invalid tokens, `403` for other roles).
- The job must belong to the caller's organization and must not be archived; otherwise `404` with `{"detail": "Job not found"}`. Candidates and resumes are scoped to the same organization, so cross-tenant data is never scored or listed.
- Invalid query parameters or `job_id` values return `422`; unexpected failures return `500` with `{"detail": "Internal server error"}`.
- Responses never include phone numbers, raw resume text, filenames, storage keys, hashes, processing tokens, prompts, model names, token counts, costs, or full structured profiles. Only the candidate summary (`full_name`, `email`), evidence fields, and `resume_id`/`extraction_id` references are returned.

#### Query parameters

- `page` (`>= 1`, default `1`) and `page_size` (`1-100`, default `20`).
- `min_score` (`0-100`, optional): keeps only candidates whose `overall_score` is `>= min_score`; candidates without a score are always excluded when this filter is set.
- `sort_by`: `score` (default) or `created_at`; `sort_order`: `asc` or `desc` (default `desc`).
- With `sort_by=score`, scored candidates are ordered by `overall_score`, and candidates without a score (`null`) are always placed last regardless of `sort_order`. Ties are broken by `candidate_id` ascending for stable pagination.
- With `sort_by=created_at`, candidates are ordered by `Candidate.created_at`, again with `candidate_id` ascending as the tie-breaker.
- Filtering, sorting, and pagination happen in memory after scoring. The endpoint runs a fixed number of queries per request (job with requirements, candidates, resumes, latest extractions) independent of page size.

#### Candidate selection and `match_status`

1. Candidates are those in the caller's organization with at least one resume on the job.
2. For each resume, only its latest extraction attempt is considered (ordered by `attempt_number`, then `created_at`, then id, newest first).
3. A `completed` attempt is scored only if its stored JSON validates against the strict `ResumeProfile` schema. Among a candidate's valid completed attempts, the most recent one is used (by `created_at`, then `attempt_number`, then id). An older completed resume can still be used when a newer resume is pending or failed, but a resume's own latest pending/failed/invalid attempt hides that resume's older valid attempts.
4. When no valid completed attempt exists, the candidate is still listed (unless `min_score` removes it) with `overall_score: null`, `applied_weights: null`, `signals: null`, empty skill lists, `resume_id: null`, `extraction_id: null`, and a readiness note derived from the most recent latest-per-resume attempt.

| `match_status` | Meaning |
| --- | --- |
| `matched` | A valid profile was scored and `overall_score` is present. |
| `insufficient_job_requirements` | A valid profile was evaluated, but the job has no positive-weight signal the engine can evaluate (for example, no required/preferred skills and no experience range), so `overall_score` is `null`. Signals and evidence are still returned. |
| `no_extraction` | None of the candidate's resumes on this job has an extraction attempt. |
| `extraction_pending` | The candidate's most recent latest-per-resume attempt is pending. |
| `extraction_processing` | The most recent latest-per-resume attempt is processing. |
| `extraction_failed` | The most recent latest-per-resume attempt failed and no valid completed attempt is available. |
| `extraction_invalid` | The most recent latest-per-resume attempt is completed, but no stored completed profile passed `ResumeProfile` validation. |

#### Signals, weights, and formula

Signals are always returned in this order: `required_skills`, `relevant_experience`, `preferred_skills`, `education`, `certifications`. Each signal reports `status` (`evaluated` or `not_evaluated`), optional `reason_code`, `explanation`, `configured_weight`, `applied_weight`, `score` (raw `0.0-1.0`, rounded to 4 decimals, or `null`), and `contribution` (weighted points, or `null`).

| Signal | Default weight | Evaluation |
| --- | --- | --- |
| `required_skills` | 40 | `must_have` job skills. Each requirement has its own integer weight (`>= 1`). Raw score = matched requirement weight / total requirement weight. Names are normalized (trim, collapse whitespace, casefold) and resolved through the effective alias map (built-in defaults plus `MATCH_SKILL_ALIASES`); matching is exact on canonical keys, with no substring or fuzzy matching. Direct evidence comes from `skills[].name` and `additional_information` (`tools`, `frameworks`, `platforms`, `languages`, `other`). Inferred evidence comes from `work_experience`/`projects` structured `technologies` and deterministic whole-phrase scans of titles, responsibilities, achievements, project names/descriptions, and contributions. Requirement order is deterministic (case-folded name, name, id). |
| `relevant_experience` | 30 | Compares documented experience from date-parsed `work_experience` entries with `experience_min`/`experience_max`. Below the minimum: raw score = documented months / (minimum years * 12). At or above the minimum, and at or below any posted maximum: `1.0`. Above the posted maximum: also `1.0` (candidates are not penalized for exceeding the maximum). |
| `preferred_skills` | 15 | `nice_to_have` job skills, excluding any skill already listed as required (by canonical key). Raw score = matched preferred requirement weight / total preferred requirement weight. Uses the same alias, normalization, and direct/inferred evidence rules as required skills. |
| `education` | 10 | Evaluated when `jobs.education_min_level` is set. The candidate's highest detected level comes from structured `education[].degree` entries using keyword/abbreviation detection (for example `Master of Science`/`MSc` -> `master`, `PhD` -> `doctorate`, uppercase two-letter abbreviations only to avoid false positives). Below the requirement: raw score = candidate level rank / required level rank (1-5). At or above the requirement: `1.0`. No detected education evidence scores `0.0` with comparison `no_education_evidence` and a note. |
| `certifications` | 5 | Evaluated when `jobs.required_certifications` has names. Requirement and candidate certification names are trimmed, deduplicated, casefolded, and normalized to space-separated words; a required certification matches when its normalized phrase appears as a whole phrase inside a candidate certification name (for example `AWS Certified` matches `AWS Certified Solutions Architect` and `CKA` matches `CKA-Certified`, but not the reverse). Raw score = matched required certifications / total required certifications. |

Formula:

- Let `W` be the sum of configured weights of evaluated signals that have a positive configured weight. For each such signal: `applied_weight = 100 * configured_weight / W`; `contribution = 100 * configured_weight * raw_score / W`.
- `overall_score = 100 * sum(configured_weight * raw_score) / W` (the sum of contributions).
- Rounding uses `ROUND_HALF_UP`: applied weights, contributions, and `overall_score` are rounded to 2 decimals; raw signal scores are rounded to 4 decimals. Individually rounded applied weights may not sum to exactly `100.00`.
- A signal that is evaluated but has configured weight `0` has `applied_weight: 0.0`, `contribution: 0.0`, and does not affect the score; an evidence note records this.
- Not-evaluated signals (missing job data, or experience entries with no usable dates) get `applied_weight: 0.0` and `contribution: null`, and their configured weight is redistributed proportionally across the evaluated positive-weight signals.
- If `W = 0` (no evaluated signal has positive weight), `overall_score` is `null` and `match_status` is `insufficient_job_requirements`.
- `configured_weights` in the response envelope shows the weights in effect for the request. They come from Settings, not per-request query parameters.

| Reason code | Signal | Meaning |
| --- | --- | --- |
| `no_required_skills` | `required_skills` | The job has no `must_have` skills. |
| `no_preferred_skills` | `preferred_skills` | The job has no `nice_to_have` skills after excluding required duplicates. |
| `no_experience_range` | `relevant_experience` | Both `experience_min` and `experience_max` are `null`. |
| `experience_dates_unavailable` | `relevant_experience` | The profile has work entries, but none has both a usable start and a usable end date. |
| `education_requirement_unavailable` | `education` | The job has no `education_min_level` requirement. |
| `certification_requirement_unavailable` | `certifications` | The job has no non-blank `required_certifications` after cleaning/deduplication. |

#### Weight configuration

Weights are read from Settings (environment variables or repository-root `.env`) at request time and validated at startup. Each weight must be an integer `0-100`; the five values must sum to exactly `100`, otherwise Settings validation fails with `Match weights must sum to 100; got <total>`.

| Setting | Env var | Default |
| --- | --- | --- |
| `match_weight_required_skills` | `MATCH_WEIGHT_REQUIRED_SKILLS` | `40` |
| `match_weight_relevant_experience` | `MATCH_WEIGHT_RELEVANT_EXPERIENCE` | `30` |
| `match_weight_preferred_skills` | `MATCH_WEIGHT_PREFERRED_SKILLS` | `15` |
| `match_weight_education` | `MATCH_WEIGHT_EDUCATION` | `10` |
| `match_weight_certifications` | `MATCH_WEIGHT_CERTIFICATIONS` | `5` |
| `match_skill_aliases` | `MATCH_SKILL_ALIASES` | `{}` (JSON object) |

`MATCH_SKILL_ALIASES` maps alias strings to canonical skill names as a JSON object, for example `{"pg": "PostgreSQL", "tf": "Terraform"}`. It extends the built-in alias groups in `app/matching/skills.py` (for example `Postgres` -> `PostgreSQL`, `JS` -> `JavaScript`, `TS` -> `TypeScript`, `Node`/`NodeJS` -> `Node.js`, `ReactJS` -> `React`, `K8s` -> `Kubernetes`, `Golang` -> `Go`). Blank keys or values, normalized duplicate aliases, aliases that remap a built-in alias or canonical name to a different canonical skill, alias chains through another configured alias, and non-string values fail Settings validation at startup. Newly named custom canonical skills are also registered as their own matching term for direct and prose evidence. The API reads aliases on each request; the worker does not use them. Weights must still sum to exactly 100.

With defaults and a job that has required skills, preferred skills, and an experience range, while `education_min_level` and `required_certifications` are unset, the unavailable education (10) and certifications (5) weights are redistributed across the remaining 85 points: required skills `47.06`, relevant experience `35.29`, preferred skills `17.65`. When education and/or certification requirements are present, those signals are evaluated and participate with their configured weights; applied weights are normalized across evaluated positive-weight signals so they sum to approximately 100.

#### Experience parsing rules

The engine parses `work_experience[].start_date` and `end_date` from the extracted profile:

- Recognized dates: `YYYY`, `YYYY-MM` (also `YYYY-MM-DD` and `YYYY/MM[/DD]`), `MM/YYYY`, and month name plus year (`Jan 2020`, `January 2020`, `Sept. 2021`, `Jan, 2020`). Years must be `1900-2100`.
- End dates of `Present`, `Current`, `Now`, or `Ongoing` (optionally with a trailing period) use the evaluation month (the server's current UTC date).
- A year-only start means January of that year; a year-only end covers the full year through December. A month-precision end is exclusive at the start of that month, except a role whose start and end are the same month counts as one month.
- Future dates are clamped to the evaluation month, and intervals are merged before summing, so overlapping roles are counted once. Documented experience is reported in years rounded to 2 decimals.
- No `work_experience` entries: documented experience is evaluated as 0 years (with a note) against the posted range.
- Entries exist but none has both a parseable start and a parseable end/`Present`: `relevant_experience` is `not_evaluated` with `experience_dates_unavailable` and its weight is redistributed.
- Entries with missing or unparseable dates are excluded from the documented estimate, and a note reports how many roles were excluded. The signal includes `required_min_years`, `required_max_years`, `candidate_experience_years`, `dated_roles_used`, `roles_total`, `roles_without_usable_dates`, and `comparison` (`below_minimum`, `meets_minimum`, `within_range`, or `above_maximum`).

`missing_or_insufficient_evidence` collects human-readable notes: missing job requirements/signals, missing required/preferred skills, inferred-only skill matches (lower confidence than direct skills listings), missing required certifications or no candidate certification names, no detectable education level, experience date limitations, zero-weight signals, and the no-score case.

#### Request and response example

`GET /api/v1/jobs/3f0c7d38-3a7e-4a5b-9f6e-2f9e3b6c1a10/matches?page=1&page_size=20&sort_by=score&sort_order=desc`

Using the job from the Jobs API example (required `Python` weight 5 and `PostgreSQL` weight 4, preferred `Docker` weight 2, experience 3-6 years), default weights, and a candidate whose extracted profile lists only `Python` and `PostgreSQL` and has no work experience entries:

```json
{
  "job": {
    "id": "3f0c7d38-3a7e-4a5b-9f6e-2f9e3b6c1a10",
    "title": "Senior Backend Engineer",
    "experience_min": 3,
    "experience_max": 6
  },
  "configured_weights": {
    "required_skills": 40,
    "relevant_experience": 30,
    "preferred_skills": 15,
    "education": 10,
    "certifications": 5
  },
  "items": [
    {
      "candidate_id": "d1e2f3a4-b5c6-4d7e-8f90-1a2b3c4d5e6f",
      "full_name": "Alice Example",
      "email": "alice@example.com",
      "match_status": "matched",
      "overall_score": 47.06,
      "matched_required_skills": ["Python", "PostgreSQL"],
      "missing_required_skills": [],
      "matched_preferred_skills": [],
      "required_skill_coverage": 1.0,
      "evidence_completeness": 1.0,
      "applied_weights": {
        "required_skills": 47.06,
        "relevant_experience": 35.29,
        "preferred_skills": 17.65,
        "education": 0.0,
        "certifications": 0.0
      },
      "signals": {
        "required_skills": {
          "status": "evaluated",
          "reason_code": null,
          "explanation": "Matched 2 of 2 required skills (9 of 9 requirement weight).",
          "configured_weight": 40,
          "applied_weight": 47.06,
          "score": 1.0,
          "contribution": 47.06,
          "matched_skills": [
            {
              "name": "Python",
              "weight": 5,
              "matched_as": "Python",
              "evidence_type": "direct",
              "evidence": [
                {
                  "evidence_type": "direct",
                  "source": "skills",
                  "location": "skills[0]",
                  "matched_text": "Python",
                  "context": null
                }
              ]
            },
            {
              "name": "PostgreSQL",
              "weight": 4,
              "matched_as": "PostgreSQL",
              "evidence_type": "direct",
              "evidence": [
                {
                  "evidence_type": "direct",
                  "source": "skills",
                  "location": "skills[1]",
                  "matched_text": "PostgreSQL",
                  "context": null
                }
              ]
            }
          ],
          "missing_skills": [],
          "matched_weight": 9,
          "total_weight": 9
        },
        "relevant_experience": {
          "status": "evaluated",
          "reason_code": null,
          "explanation": "Documented experience is 0 years with no work experience entries in the extracted profile, below the required minimum of 3 years.",
          "configured_weight": 30,
          "applied_weight": 35.29,
          "score": 0.0,
          "contribution": 0.0,
          "required_min_years": 3,
          "required_max_years": 6,
          "candidate_experience_years": 0.0,
          "dated_roles_used": 0,
          "roles_total": 0,
          "roles_without_usable_dates": 0,
          "comparison": "below_minimum"
        },
        "preferred_skills": {
          "status": "evaluated",
          "reason_code": null,
          "explanation": "Matched 0 of 1 preferred skills (0 of 2 requirement weight).",
          "configured_weight": 15,
          "applied_weight": 17.65,
          "score": 0.0,
          "contribution": 0.0,
          "matched_skills": [],
          "matched_weight": 0,
          "total_weight": 2
        },
        "education": {
          "status": "not_evaluated",
          "reason_code": "education_requirement_unavailable",
          "explanation": "The job posting has no structured education requirement; this signal was not evaluated and its weight was redistributed.",
          "configured_weight": 10,
          "applied_weight": 0.0,
          "score": null,
          "contribution": null,
          "required_level": null,
          "candidate_level": null,
          "candidate_degree": null,
          "comparison": null
        },
        "certifications": {
          "status": "not_evaluated",
          "reason_code": "certification_requirement_unavailable",
          "explanation": "The job posting has no structured certification requirement; this signal was not evaluated and its weight was redistributed.",
          "configured_weight": 5,
          "applied_weight": 0.0,
          "score": null,
          "contribution": null,
          "matched_certifications": [],
          "missing_certifications": []
        }
      },
      "missing_or_insufficient_evidence": [
        "No work experience entries are present in the extracted resume profile; documented experience is treated as 0 years.",
        "The job posting has no structured education requirement; education was not evaluated and its weight was redistributed.",
        "The job posting has no structured certification requirement; certifications were not evaluated and its weight was redistributed."
      ],
      "resume_id": "e2f3a4b5-c6d7-4e8f-9a0b-2c3d4e5f6a7b",
      "extraction_id": "f3a4b5c6-d7e8-4f9a-8b1c-3d4e5f6a7b8c"
    }
  ],
  "total": 1,
  "page": 1,
  "page_size": 20,
  "total_pages": 1,
  "has_next": false,
  "has_previous": false
}
```

The overall score is `47.06` because only the required-skills signal contributes: `100 * 40 * 1.0 / 85`.

A candidate who cannot be scored yet is returned with null scoring fields and a readiness note, for example:

```json
{
  "candidate_id": "b7c8d9e0-f1a2-4b3c-8d4e-5f6a7b8c9d0e",
  "full_name": "Bob Example",
  "email": "bob@example.com",
  "match_status": "extraction_pending",
  "overall_score": null,
  "matched_required_skills": [],
  "missing_required_skills": [],
  "matched_preferred_skills": [],
  "required_skill_coverage": null,
  "evidence_completeness": null,
  "applied_weights": null,
  "signals": null,
  "missing_or_insufficient_evidence": [
    "The candidate's latest extraction attempt is pending."
  ],
  "resume_id": null,
  "extraction_id": null
}
```

#### Limitations and intended use

- Skill matching is deterministic and lexical after whitespace/case normalization and alias resolution (built-in aliases plus `MATCH_SKILL_ALIASES`, for example `Postgres` -> `PostgreSQL`, `JS` -> `JavaScript`, `K8s` -> `Kubernetes`). There is no semantic similarity, embedding search, fuzzy matching, or substring matching for skills. Inferred matches come only from deterministic whole-phrase scans of structured `technologies` and work-experience/project prose, or exact alias matches in those fields; ambiguous short prose terms (`go`, `node`, `react`) are excluded from prose scanning so ordinary words do not create matches. Inferred-only matches are lower confidence than direct skills listings and are flagged in `missing_or_insufficient_evidence`.
- Education scoring is a keyword/abbreviation heuristic over structured `education[].degree` values and selects the highest recognized level; it is not credential verification. Certification scoring is normalized phrase containment within extracted certification names and does not verify issuers, dates, or broad equivalence between unrelated certification names.
- Relevant experience is a lower-bound estimate from free-text work dates the parser recognizes, not verified employment history. Undated roles are excluded, year-only dates are approximations, and `Present`/future clamping uses the server's current UTC date.
- Matching reads the latest valid AI extraction; it never triggers extraction, retries, or revalidation fixes. Missing, pending, failed, or schema-invalid extractions produce readiness statuses instead of scores.
- Scores are computed per request in memory across all candidates with resumes on the job, with a constant number of SQL queries and no persisted scores. This suits small and medium job candidate sets; memory and compute grow with the number of candidates and their profile sizes, and no hard volume cap is enforced. A reproducible in-memory benchmark of `ResumeProfile` validation plus `match_profile_to_job` scoring (excluding database queries, HTTP, response serialization, and AI calls) is available with `python -m scripts.benchmark_matching --candidates 100 1000 5000`; it reports elapsed time, candidates per second, milliseconds per candidate, and a deterministic score checksum. Very large jobs would need stored/precomputed scores or database-side ranking instead of this per-request fan-out.
- Scores are explainable decision support, not automated hiring decisions. No candidate is rejected or advanced automatically and no hiring recommendation is generated; review the evidence notes and source resume alongside any score.

Key files: `app/matching/engine.py`, `app/matching/weights.py`, `app/matching/skills.py`, `app/matching/evidence.py`, `app/matching/credentials.py`, `app/repositories/matching_repository.py`, `app/services/matching_service.py`, `app/schemas/matching.py`, `app/api/v1/endpoints/matches.py`, `app/core/config.py`, `app/models/job.py`, `app/schemas/job.py`, `app/services/job_service.py`, `scripts/benchmark_matching.py`, and migration `alembic/versions/0005_job_credentials.py`. Tests: `tests/test_matching_engine.py`, `tests/test_skill_normalization.py`, `tests/test_matching_evidence.py`, `tests/test_matching_credentials.py`, and `tests/test_matching_benchmark.py` (unit) plus `tests/test_job_matches_api.py` and `tests/test_jobs.py` (API, isolation, query-count, and job credential CRUD checks).

### Recruiter workflow API (`/api/v1`, Phase 6)

Phase 6 adds a recruiter-driven hiring pipeline over existing candidate and resume records. It uses migration `0006_recruiter_workflow` and adds no AI calls, embeddings, automatic rejection, or frontend. Recruiters and admins can shortlist candidates for an active job, update pipeline status, record explicit hiring decisions, and inspect immutable transition history. Candidate involvement is checked against existing `resumes` rows for the job and organization; no automatic application is created by upload or matching.

#### Endpoints

All routes require a Bearer JWT from `/auth/login` (admin or recruiter role), and the organization always comes from the token, never from the request body. `{job_id}` and `{candidate_id}` are UUIDs. The candidate must belong to the caller's organization and be associated with the active job through at least one existing resume; otherwise the API returns `404`.

| Method | Path | Success | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/v1/jobs/{job_id}/candidates/{candidate_id}/shortlist` | `201` first, `200` if already shortlisted | Add to shortlist idempotently; returns the application |
| `DELETE` | `/api/v1/jobs/{job_id}/candidates/{candidate_id}/shortlist` | `204` | Remove from shortlist idempotently; missing or `new` is a no-op |
| `GET` | `/api/v1/jobs/{job_id}/shortlist` | `200` | Paginated shortlisted candidates for the active job |
| `PATCH` | `/api/v1/jobs/{job_id}/candidates/{candidate_id}/status` | `200` | Apply a validated status transition; implicit-`new` no-op returns `null` |
| `POST` | `/api/v1/jobs/{job_id}/candidates/{candidate_id}/decisions` | `201` changed, `200` repeated target | Record one of the explicit hiring decisions |
| `GET` | `/api/v1/jobs/{job_id}/candidates/{candidate_id}/history` | `200` | Chronological immutable application history |

`PATCH .../status` accepts `{ "status": "<application status>", "reason": "<optional up to 1000 chars>" }`; `POST .../decisions` accepts `{ "decision": "move_to_interview" | "select" | "reject" | "hire" | "withdraw", "reason": "<optional up to 1000 chars>" }`. Whitespace-only reasons become `null`, and unknown body fields (including `org_id` or `recruiter_user_id`) return `422`. Body validation failures and invalid transitions return `422` with `{"detail": "..."}`; missing, archived, cross-organization, or unassociated resources return `404`; missing/invalid tokens return `401`; unexpected failures return `500` with `{"detail": "Internal server error"}`.

The application response shape is `{ "id", "org_id", "job_id", "candidate_id", "status", "created_at", "updated_at" }`. For `PATCH .../status`, the response body is that application object when a persisted application row exists, including a same-status no-op. If no application row exists and the requested status is the implicit initial `new`, the request is a no-op that returns `200 OK` with JSON `null` and creates neither an application nor history row. `GET .../shortlist` returns `{ "job_id", "items", "total", "page", "page_size", "total_pages", "has_next", "has_previous" }`; each item contains `application_id`, `candidate_id`, `full_name`, `email`, `status`, `created_at`, and `updated_at`. It filters strictly to `status = "shortlisted"` and orders newest applications first with an `id` tie-break. `page` defaults to `1` and `page_size` to `20` (maximum `100`). A decision response is `{ "application": {...}, "history": {...} | null }`; a repeated no-op request returns `history: null`. History responses are `{ "job_id", "candidate_id", "items", "total" }`, ordered oldest first, with each item containing `id`, `org_id`, `job_id`, `candidate_id`, `previous_status`, `new_status`, `action`, `reason`, `recruiter_user_id`, and `created_at`. Responses never include resume text, storage keys, processing tokens, or other resume internals.

#### Statuses, transitions, and decisions

Valid application statuses are `new`, `shortlisted`, `interview`, `selected`, `hired`, `rejected`, and `withdrawn`. Allowed transitions are exact; any other target returns `422`:

| Current status | Allowed next statuses |
| --- | --- |
| `new` | `shortlisted`, `rejected`, `withdrawn` |
| `shortlisted` | `interview`, `rejected`, `withdrawn`, `new` |
| `interview` | `selected`, `rejected`, `withdrawn` |
| `selected` | `hired`, `rejected`, `withdrawn` |
| `hired`, `rejected`, `withdrawn` | none (terminal) |

`DELETE .../shortlist` transitions `shortlisted` to `new` and is a no-op for a missing record or `new`; attempting to remove an advanced status (for example `interview`, `hired`, or `rejected`) returns `422`. A status `PATCH` or shortlist `POST` performs a state change only when the target differs from the current status, and repeated identical requests return without adding duplicate history. For a candidate-job pair with no application row, the current status is treated as the implicit initial `new`: `PATCH .../status` with `new` returns `null` without creating a row, while a valid transition creates one. Decisions map to targets as follows: `move_to_interview` → `interview`, `select` → `selected`, `reject` → `rejected`, `hire` → `hired`, and `withdraw` → `withdrawn`; decisions obey the same transition table and a repeated decision targeting the current status is a `200` no-op with no new history. When a valid first action is applied to a candidate-job pair with no application row, an application starting from `new` is created in the same transaction.

Actual transitions append one immutable `candidate_application_history` row with the previous/new status, action (`shortlist_added`, `shortlist_removed`, `status_updated`, or the decision name), optional reason, `created_at`, and `recruiter_user_id`. History entries are included in the same transaction as the application change, are never rewritten or exposed through update/delete endpoints, and retain the recruiter UUID even if the user is later deleted (the actor column deliberately has no foreign key to `users`). There is no automatic progression or rejection; an explicit caller action is required.

#### Example requests and responses

```http
POST /api/v1/jobs/9b4f0d2a-2f5a-4c34-9f3a-2f0c3b4e5d6a/candidates/5d8f2a1b-3c4d-4e5f-8a9b-0c1d2e3f4a5b/shortlist
Authorization: Bearer <access_token>
```

First request: `201 Created`:

```json
{
  "id": "0f7d6c5b-4a39-4281-9d20-3b4c5d6e7f80",
  "org_id": "1a2b3c4d-5e6f-4071-8293-a4b5c6d7e8f9",
  "job_id": "9b4f0d2a-2f5a-4c34-9f3a-2f0c3b4e5d6a",
  "candidate_id": "5d8f2a1b-3c4d-4e5f-8a9b-0c1d2e3f4a5b",
  "status": "shortlisted",
  "created_at": "2026-12-19T10:00:00Z",
  "updated_at": "2026-12-19T10:00:00Z"
}
```

Repeating the same `POST` returns `200 OK` with the same application and adds no history row. To record an explicit decision:

```http
POST /api/v1/jobs/9b4f0d2a-2f5a-4c34-9f3a-2f0c3b4e5d6a/candidates/5d8f2a1b-3c4d-4e5f-8a9b-0c1d2e3f4a5b/decisions
Authorization: Bearer <access_token>
Content-Type: application/json

{
  "decision": "move_to_interview",
  "reason": "Strong backend systems experience"
}
```

This returns `201 Created` where `application.status` is `interview` and `history` contains the transition from `shortlisted` to `interview` with `action: "move_to_interview"` and the caller's `recruiter_user_id`. Calling `GET .../history` then returns the ordered entries for that job/candidate pair; `GET .../shortlist?page=1&page_size=20` returns the shortlist envelope.

#### Concurrency, validation, and limitations

- Application uniqueness is enforced by the database constraint on `(job_id, candidate_id)`. Existing application rows are locked with `SELECT ... FOR UPDATE` during writes; insert races are rolled back and retried so application state and history stay consistent under concurrent identical or conflicting requests. Repeated no-op writes are not recorded as transitions.
- The status action is validated against the allowed transition map in the service and again mirrored by database check constraints (`previous_status <> new_status`, valid status/action values). Request bodies reject unknown fields and invalid literals. The workflow is limited to existing org-scoped jobs/candidates/resumes; it does not create uploads, trigger AI extraction/matching, or mutate matching scores.
- History is intentionally append-only and retains the actor UUID after user deletion; it is not linked to `users`. Job archival hides the job and its workflow routes, and there is no history pagination or update/delete endpoint in this phase. Association is evaluated from the current `resumes` rows, so a pair with no remaining resume associated with the job is rejected.
- Key files: `alembic/versions/0006_recruiter_workflow.py`, `app/models/candidate_application.py`, `app/models/candidate_application_history.py`, `app/repositories/candidate_application_repository.py`, `app/services/recruiter_workflow_service.py`, `app/schemas/recruiter_workflow.py`, and `app/api/v1/endpoints/recruiter_workflow.py`. Tests: `tests/test_recruiter_workflow.py` plus updated `tests/conftest.py` and `tests/test_schema.py`.

### Notifications API (`/api/v1/notifications`, Phase 13)

Phase 13 adds an organization-scoped, recipient-isolated **in-app notifications** system using migration `0009_notifications`, with notification types extended by `0011_notification_types`. No email, SMS, WhatsApp, browser push, or external delivery providers are used.

#### Supported notification types

- Interviews: `interview_scheduled`, `interview_rescheduled`, `interview_cancelled`, `interview_completed`, `interview_no_show`
- Candidates & resumes: `candidate_added`, `candidate_shortlisted`, `candidate_removed_from_shortlist`, `candidate_status_changed`, `hiring_decision_recorded`, `resume_processing_completed`, `resume_processing_failed`
- Jobs: `job_created`, `job_status_changed`, `job_archived`
- Team: `team_member_added`

#### Recipient-selection & safety rules

- **No self-notifications:** the actor performing an action is always excluded from recipient lists.
- **No broad org-wide spam:** events target only relevant owners/stakeholders:
  - `interview_scheduled`: assigned `interviewer_user_id`.
  - `interview_rescheduled`: previous interviewer, new interviewer, and interview creator.
  - `interview_cancelled`, `interview_completed`, `interview_no_show`: assigned interviewer and interview creator.
  - Candidate shortlist/status/decision events: owning job creator (`job.created_by_user_id`) and distinct interviewers assigned to non-cancelled interviews for that `(job_id, candidate_id)`. Organization `admin` users are additionally included only for `selected` and `hired` transitions.
  - `candidate_added` (resume upload): job creator and organization `admin` users (excluding uploader).
  - `resume_processing_completed` / `resume_processing_failed`: uploader and job creator (background processing has no actor).
  - `job_created`: organization `admin` users (excluding actor).
  - `job_status_changed` (open/closed) and `job_archived`: job creator and organization `admin` users (excluding actor).
  - `team_member_added`: the newly added user receives a welcome notification at `/dashboard`; the admin actor is excluded.
- **Transaction & duplicate safety:** notifications are staged inside the same database transaction as the owning business mutation using per-recipient SQLAlchemy `SAVEPOINT`s (`begin_nested()`). A partial unique index on `(recipient_user_id, dedupe_key) WHERE dedupe_key IS NOT NULL` prevents duplicate inserts on retries without rolling back business operations.
- **Safe navigation & PII minimization:** `action_url` accepts only relative internal paths starting with `/` (rejects `//`, `://`, and `\`). Messages omit emails, passwords, tokens, and raw resume text.

#### Endpoints

All endpoints require a Bearer JWT and strictly scope queries to `(current_user.org_id, current_user.id)`. Supplying another user's or another organization's notification UUID returns `404`.

| Method | Path | Success | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/notifications` | `200` | Paginated inbox ordered newest first (`page`, `page_size`, `status=all\|unread\|read`, `type`, `search`); includes `unread_count` |
| `GET` | `/api/v1/notifications/unread-count` | `200` | Current user's unread count (`{ "unread_count": int }`) |
| `GET` | `/api/v1/notifications/{notification_id}` | `200` | Fetch one notification belonging to the current user |
| `PATCH` | `/api/v1/notifications/{notification_id}/read` | `200` | Mark one notification as read (idempotent) |
| `PATCH` | `/api/v1/notifications/read-all` | `200` | Mark all unread notifications for the current user as read (`{ "updated_count", "unread_count" }`) |
| `DELETE` | `/api/v1/notifications/{notification_id}` | `204` | Delete one notification belonging to the current user |
| `DELETE` | `/api/v1/notifications` | `204` | Clear all notifications belonging to the current user |

#### Frontend & known limitations

- `/notifications` includes status tabs (`All` / `Unread` / `Read`), event type filter, debounced search, relative timestamps, safe entity navigation, mark read / mark all read, delete confirmation, clear-all confirmation, pagination, and loading/empty/error states.
- The app shell (`NotificationsProvider`) fetches unread count on mount, on window focus, and every 60 seconds while the tab is visible; sidebar and header display a compact badge capped at `99+` (hidden at `0`). The header bell opens a recent-notifications dropdown with mark-read/mark-all actions and safe navigation; unread-count API failures never break the shell.
- Limitations: in-app delivery only (no real-time WebSocket push or email/SMS digests); notifications are generated for mutations executed through the API services (`job_service`, `interview_service`, `recruiter_workflow_service`, `resume_service`) and team member creation (`users` routes), not retroactive historical events.

Key files: `alembic/versions/0009_notifications.py`, `alembic/versions/0011_notification_types.py`, `app/models/notification.py`, `app/schemas/notification.py`, `app/repositories/notification_repository.py`, `app/services/notification_service.py`, `app/services/resume_service.py`, `app/api/v1/endpoints/notifications.py`, `app/api/routes/users.py`, `tests/test_notifications.py`, `frontend/src/lib/notifications/*`, `frontend/src/components/notifications/*`, `frontend/src/app/(app)/notifications/page.tsx`, `frontend/src/test/notifications-page.test.tsx`, and `frontend/src/test/notifications-dropdown.test.tsx`.

### Extraction verification & hardening (Phase 14)

Phase 14 audited and verified the end-to-end resume processing, Celery worker, AI provider, PII separation, schema validation, matching integration, and frontend status flows.

- **Pipeline separation:** PDF validation, SHA-256 duplicate protection, `pypdf` text extraction, PII redaction, and deterministic matching run locally without any LLM. Structured profile extraction (`resumes.extract`) calls the configured AI provider only when an API key is configured.
- **Current AI provider status:** `AI_PROVIDER=openai` (`gpt-4o-mini`) is the default; `gemini` remains optional and inactive (`requirements-gemini.txt` is not installed by default). When `OPENAI_API_KEY` is unset or blank, `resumes.extract` dispatch is safely skipped and resumes report `extraction_status="not_started"`. **Live LLM extraction remains unverified** until an authorized `OPENAI_API_KEY` is supplied.
- **Worker image parity:** Rebuilding the Docker Compose worker (`docker compose up -d --build worker`) is required whenever `backend/app/workers` or AI extraction code changes so both `resumes.process` and `resumes.extract` are registered. Phase 14 rebuilt `hirelens-worker-1` after finding a stale pre-Task-6 image that only registered `resumes.process`.
- **Reliability & hardening:**
  - `AIExtractionService.record_enqueue_failure` skips creating an `enqueue_failed` attempt when a non-stale `processing` attempt is already active, preventing duplicate enqueue errors from masking in-flight extraction status.
  - Permanent PDF errors (`Invalid or corrupted PDF`, `Encrypted PDFs are not supported`, `No extractable text found; the PDF may be scanned or image-only`, page/text limits) fail immediately without retrying.
  - Scanned/image-only PDFs are **not** supported (no OCR pipeline).
  - Resume content is treated strictly as untrusted JSON data (`resume_text`) under `resume-extraction-v1` with PII redacted prior to any provider call; structured outputs are validated against strict `extra="forbid"` Pydantic schemas (`ResumeProfile`).
  - Matching reads only valid completed `ResumeProfile` records and surfaces `no_extraction`, `extraction_pending`, `extraction_processing`, `extraction_failed`, or `extraction_invalid` with `overall_score=null` (never zero-scored or auto-rejected).
  - No manual HTTP retry endpoint exists for failed AI extraction; retries are automatic only for transient Celery errors with capped exponential backoff.

### Downgrade and re-upgrade

```powershell
alembic downgrade base
alembic upgrade head
```

Downgrade drops the application tables (`candidate_application_history`, `candidate_applications`, `resume_extractions`, `resumes`, `upload_batches`, `candidates`, `job_requirements`, `jobs`, `users`, `organizations`) in reverse dependency order but intentionally does not drop the `vector` extension, because extensions are database-wide and may be shared by later migrations.

## pgvector outside local Docker

`infra/postgres/init/01-enable-vector.sql` runs only when the Postgres named volume is initialized for the first time. It does not run on Neon or any managed database, and it does not re-run on an existing local volume.

The first Alembic migration also executes:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

That is what covers Neon, other managed Postgres databases, and existing local volumes. The init script is only a local convenience.

## Production deployment & recovery (Phase 9B)

Current Alembic head: **`0011_notification_types (head)`** (includes `0010_auth_verification` for email OTP verification, password reset, `user_sessions`, `token_version`, and `auth_rate_limits`, and `0011_notification_types` for resume/candidate/team notifications).

### Required production environment variables

Configure separately from development (never commit `.env` or expose backend secrets to the frontend):

- **Backend (required):** `APP_ENV=production`, `DATABASE_URL` (TLS-enabled PostgreSQL 16 with `pgvector`), `REDIS_URL`, `JWT_SECRET` (unique >=32 random chars), `CORS_ORIGINS` (exact HTTPS frontend origin(s), no wildcards), `TRUSTED_HOSTS` (exact API hostname(s), optional but recommended), `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM_EMAIL`, `SMTP_USE_TLS=true` (or `SMTP_USE_SSL=true`), `SMTP_USERNAME` + `SMTP_PASSWORD` (together if auth required).
- **Backend (storage & workers):** `STORAGE_BACKEND=local` requires `UPLOAD_DIR` to point to a **persistent shared volume** mounted identically into both the API and Celery worker containers so uploaded resumes survive deploys and are readable by workers.
- **Backend (optional AI extraction):** `AI_PROVIDER=openai`, `OPENAI_API_KEY` (leave unset to skip LLM extraction safely; `gemini` remains inactive unless `requirements-gemini.txt` is installed).
- **Frontend (public only):** `NEXT_PUBLIC_API_BASE_URL` pointing to the deployed HTTPS FastAPI origin (no trailing slash). Never pass `JWT_SECRET`, `DATABASE_URL`, `SMTP_PASSWORD`, or AI API keys to `NEXT_PUBLIC_*`.

### Health & readiness probes

- `GET /health` — liveness probe (`200 {"status": "ok"}`, no DB dependency).
- `GET /health/ready` — readiness probe (`200 {"status": "ok", "database": "ok"}` when PostgreSQL responds to `SELECT 1`, or `503 {"status": "degraded", "database": "unavailable"}` without leaking internal errors).

### Deployment sequence

1. Build and start infrastructure (`db`, `redis`, `worker`), keeping named volumes intact:
   ```powershell
   docker compose up -d --build db redis worker
   ```
2. Run database migrations and verify zero drift before starting/routing traffic to the API:
   ```powershell
   cd backend
   .\.venv\Scripts\alembic.exe upgrade head
   .\.venv\Scripts\alembic.exe current
   .\.venv\Scripts\alembic.exe check
   ```
3. Start FastAPI behind HTTPS/reverse proxy with multiple workers as appropriate (omit `--reload` in production):
   ```powershell
   uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 2
   ```
4. Build and start Next.js cleanly (never run `next dev` and `next build` concurrently against `frontend/.next`):
   ```powershell
   cd frontend
   npm ci
   npm run build
   npm run start
   ```

### Backup, restore & recovery

- **PostgreSQL backup (custom format):**
  ```powershell
  docker compose exec -T db pg_dump -U hirelens -Fc hirelens > hirelens_backup.dump
  ```
- **PostgreSQL restore (to a target database):**
  ```powershell
  docker compose exec -T db pg_restore -U hirelens -d hirelens --clean --if-exists < hirelens_backup.dump
  ```
- **Uploaded resume files:** Back up the `UPLOAD_DIR` volume (`./backend/uploads` locally) alongside the database dump so `resumes.storage_key` references remain consistent.
- **Worker recovery:** `docker compose restart worker` (or `docker compose up -d --build worker` after backend/worker code changes). Verify registered tasks (`resumes.process`, `resumes.extract`) with:
  ```powershell
  docker compose exec -T worker celery -A app.workers.celery_app:celery_app inspect registered
  docker compose exec -T worker celery -A app.workers.celery_app:celery_app inspect ping
  ```
- **Known production blockers (must be supplied before go-live):** real SMTP provider credentials (external email delivery not yet tested), persistent shared `UPLOAD_DIR` volume or future object storage backend, optional `OPENAI_API_KEY` (live LLM extraction remains unverified), HTTPS reverse proxy / domain TLS termination, and explicit production `CORS_ORIGINS` / `TRUSTED_HOSTS`.

## Stop and reset

```powershell
docker compose stop      # stop containers, keep data
docker compose down      # remove containers, keep named volumes and data
docker compose down -v   # remove containers and volumes (next start re-runs the init script)
```

Redis uses append-only persistence and Postgres uses a named volume, so data survives `down` and `up`. Only `down -v` deletes it. Tests never touch the `hirelens` database.
