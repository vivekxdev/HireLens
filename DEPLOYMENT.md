# HireLens — Production Deployment & Infrastructure Blueprint (Phase E.2)

> **Status:** Blueprint & containerization ready locally. **No cloud accounts created, no paid services provisioned, and no public deployment performed yet.** Explicit approval is required before provisioning infrastructure or migrating production databases.

---

## 1. Deployment Architecture

```mermaid
flowchart LR
    U["Recruiters / Admins (HTTPS)"] --> RP["TLS Reverse Proxy (Caddy / Nginx / Platform Edge)"]
    RP -->|"/ (app.domain.com)"| FE["Next.js 15 Frontend (non-root)"]
    RP -->|"/ (api.domain.com)"| API["FastAPI Backend (uvicorn, non-root)"]
    API --> PG["PostgreSQL 16 + pgvector (SSL, private)"]
    API --> RD["Redis 7.4 (auth + TLS/private)"]
    API --> ST["Shared Persistent Volume / S3 (Phase E.3)"]
    RD --> WK["Celery Worker (non-root, 1GB mem limit)"]
    WK --> PG
    WK --> ST
    API --> EM["Resend HTTPS API or TLS SMTP"]
    WK -.optional.-> AI["OpenAI API (if OPENAI_API_KEY set)"]
```

---

## 2. Provider Comparison & Monthly Cost Estimates

| Component | Option A: Managed PaaS (Recommended Low-Ops) | Option B: Single-Host VPS (`docker-compose.prod.yml`) |
| --- | --- | --- |
| **Frontend (Next.js 15)** | Vercel Hobby (non-commercial) / Pro (~$20/mo) or Render Web ($7/mo) | Container on VPS ($0 extra) |
| **Backend (FastAPI)** | Render Starter ($7/mo) or Railway (~$5–$10/mo) | Container on VPS ($0 extra) |
| **Celery Worker** | Render Background Worker ($7/mo) or Railway (~$5–$10/mo) | Container on VPS ($0 extra) |
| **PostgreSQL 16 + pgvector** | Neon Free (0.5 GB, scale-to-zero) / Launch (~$19/mo) or Supabase Free/Pro ($25/mo) | Container on VPS + encrypted off-host backups |
| **Redis (auth + TLS)** | Upstash Free (500k cmds/mo) / Pay-as-you-go (~$0–$10/mo) | Container on VPS (`--requirepass`, internal net only) |
| **Resume Storage** | Render Persistent Disk ($0.25/GB/mo) or S3/R2 (requires E.3 S3 adapter) | Shared Docker volume `uploads_data` (`LocalFileStorage` works **natively** today!) |
| **Transactional Email** | Resend Free (3,000 emails/mo) / Pro ($20/mo) | Resend Free (3,000 emails/mo) / TLS SMTP |
| **TLS / Reverse Proxy** | Managed automatically by platform | Caddy (auto Let's Encrypt HTTPS) |
| **Monitoring** | Sentry Free tier (5k errors/mo) + UptimeRobot Free | Sentry Free tier + UptimeRobot Free |
| **Estimated Monthly Total** | **~$21–$75/mo** (managed backups, HA options, **needs shared disk/S3 for separate API + worker**) | **~$6–$24/mo** (e.g., Hetzner/DO 2 vCPU / 4–8 GB RAM — **native shared volume for `LocalFileStorage`**, manual OS/backup ops) |

> **Critical Storage Reality:** Currently only `STORAGE_BACKEND=local` is implemented ([factory.py](file:///c:/Users/Vivek/Desktop/HR%20screening/backend/app/storage/factory.py)). Deploying API and Celery worker on **separate** managed services without a shared persistent disk or an S3 adapter (deferred to Phase E.3) will cause worker file-not-found errors. Option B (single-host Docker Compose with shared `uploads_data` volume) or a platform supporting a shared mounted volume works immediately without code changes.

---

## 3. Required Production Environment Variables (Names Only — Never Real Secrets)

| Variable | Required | Description / Example Placeholder |
| --- | :---: | --- |
| `APP_ENV` | Yes | `production` (fails closed on insecure defaults; disables `/docs`) |
| `JWT_SECRET` | Yes | ≥ 32-char CSPRNG secret (`<generated-48-byte-secret>`) |
| `JWT_EXPIRE_MINUTES` | No | `30` (range 5–1440) |
| `SESSION_EXPIRE_DAYS` | No | `7` (range 1–90) |
| `TRUSTED_HOSTS` | Yes | `api.<your-domain>` (no wildcards, no scheme) |
| `TRUSTED_PROXIES` | Recommended | Reverse proxy IP/CIDR only (never `0.0.0.0/0`) |
| `CORS_ORIGINS` | Yes | `https://app.<your-domain>` (HTTPS only, no localhost/wildcard) |
| `FRONTEND_BASE_URL` | Yes | `https://app.<your-domain>` (HTTPS only, no path) |
| `NEXT_PUBLIC_API_BASE_URL` | Yes (frontend build) | `https://api.<your-domain>` |
| `DATABASE_URL` | Yes | `postgresql+psycopg://<user>:<pass>@<host>:5432/<db>?sslmode=require` |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Compose DB | Strong unique credentials |
| `REDIS_URL` | Yes | `rediss://default:<pass>@<host>:6379/0` (or private-net `redis://:<pass>@redis:6379/0`) |
| `REDIS_PASSWORD` | Compose Redis | Strong unique password |
| `EMAIL_PROVIDER` | Yes | `resend` or `smtp` (or `auto`) |
| `RESEND_API_KEY` + `EMAIL_FROM_EMAIL` | If Resend | `<resend-api-key>`, `no-reply@<verified-domain>` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM_EMAIL`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_USE_TLS`/`SMTP_USE_SSL` | If SMTP | TLS/SSL mandatory in production |
| `UPLOAD_DIR` / `STORAGE_BACKEND` | Yes | `/app/uploads` / `local` |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Optional | Unset to safely skip AI extraction; `gpt-4o-mini` if enabled |

---

## 4. Database, Migrations, Backup & Restore Procedure
1. **Verify current revision BEFORE migrating:**
   ```bash
   docker compose -f docker-compose.prod.yml exec api alembic current
   docker compose -f docker-compose.prod.yml exec api alembic heads
   ```
2. **Take a pre-migration backup (`pg_dump -Fc`):**
   ```bash
   pg_dump -Fc "$DATABASE_URL" > "hirelens_backup_$(date -u +%Y%m%dT%H%M%SZ).dump"
   ```
3. **Run additive migrations (only after explicit approval):**
   ```bash
   docker compose -f docker-compose.prod.yml exec api alembic upgrade head
   ```
4. **Backup Retention & Restore Verification:**
   - Daily automated snapshots (retain 7 daily, 4 weekly, 3 monthly); store encrypted off-host (e.g., private S3/B2 bucket).
   - **Verification rule:** A backup is not considered verified until restored into an isolated scratch PostgreSQL 16 + `pgvector` database and row counts + `alembic current` are confirmed.

---

## 5. Email DNS Checklist
- Verified sender domain in Resend (or SMTP provider).
- **SPF** TXT record authorizing provider.
- **DKIM** CNAME/TXT records verified.
- **DMARC** TXT record (`v=DMARC1; p=quarantine; rua=mailto:dmarc@<domain>`).
- Verify all three email flows after approval: verification OTP, password reset OTP, team invitation link.
- Logging remains domain-only (never logs OTPs, tokens, or full email addresses).

---

## 6. Monitoring, Health Checks & Rollback
- **Liveness:** `GET /health` → `200 {"status": "ok"}`.
- **Readiness:** `GET /health/ready` → checks both PostgreSQL `SELECT 1` and Redis `PING` (`200` / `503`).
- **Worker health:** `celery -A app.workers.celery_app:celery_app inspect ping`.
- **Alerts:** External uptime check every 1–5 min on frontend HTTPS and backend `/health/ready`; alert on `5xx` spikes, disk usage > 80%, and worker restart loops.
- **Error monitoring:** Connect Sentry SDK (optional, deferred to post-approval setup) to capture backend/frontend exceptions without PII.
- **Rollback:**
  1. Re-tag/deploy previous immutable container image digest.
  2. Roll back additive Alembic migrations only when explicitly verified non-destructive (prefer forward-fix migrations in production).
  3. Re-verify `GET /health/ready` and critical auth/job smoke checks.
