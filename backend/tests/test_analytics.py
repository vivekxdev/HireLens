from datetime import datetime, timedelta, timezone
import uuid

from auth_helpers import register_and_verify
from app.models import (
    Candidate,
    CandidateApplication,
    CandidateApplicationHistory,
    Interview,
    InterviewFeedback,
    Job,
    Resume,
)


def _register_and_login(client, email: str, org_name: str, password: str = "StrongPass!123"):
    reg = register_and_verify(
        client, email=email, password=password, organization_name=org_name
    )
    login = client.post("/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200
    return reg, {"Authorization": f"Bearer {login.json()['access_token']}"}


def test_analytics_requires_auth_and_validates_dates(client):
    assert client.get("/api/v1/analytics/overview").status_code == 401
    _, headers = _register_and_login(client, "an-val@example.com", "Analytics Val Org")

    bad = client.get(
        "/api/v1/analytics/overview",
        params={
            "date_from": "2027-02-01T00:00:00Z",
            "date_to": "2027-01-01T00:00:00Z",
        },
        headers=headers,
    )
    assert bad.status_code == 422


def test_analytics_empty_dataset(client):
    _, headers = _register_and_login(client, "an-empty@example.com", "Empty Org")

    ov = client.get("/api/v1/analytics/overview", headers=headers).json()
    assert ov["total_jobs"] == 0
    assert ov["active_jobs"] == 0
    assert ov["closed_jobs"] == 0
    assert ov["total_candidates"] == 0
    assert ov["total_interviews"] == 0
    assert ov["completed_interviews"] == 0
    assert ov["hired_candidates"] == 0
    assert ov["avg_time_to_hire_days"] is None
    assert ov["time_to_hire_sample_size"] == 0

    fn = client.get("/api/v1/analytics/hiring-funnel", headers=headers).json()
    assert fn["entered_workflow"] == 0
    assert all(stage["conversion_from_entered_pct"] is None for stage in fn["stages"])

    jb = client.get("/api/v1/analytics/jobs", headers=headers).json()
    assert jb["total"] == 0
    assert jb["items"] == []

    iv = client.get("/api/v1/analytics/interviews", headers=headers).json()
    assert iv["total_interviews"] == 0
    assert iv["completion_rate_pct"] is None
    assert iv["averages"]["overall"] is None

    tr = client.get("/api/v1/analytics/trends?granularity=month", headers=headers).json()
    assert tr["candidates"] == []
    assert tr["interviews"] == []
    assert tr["hires"] == []


def test_analytics_aggregations_no_double_counting_and_isolation(client, db_session):
    admin_a, headers_a = _register_and_login(client, "an-a@example.com", "Org A")
    _, headers_b = _register_and_login(client, "an-b@example.com", "Org B")
    org_a = uuid.UUID(admin_a["org_id"])
    user_a = uuid.UUID(admin_a["id"])

    now = datetime.now(timezone.utc)
    t_ten_days_ago = now - timedelta(days=10)
    t_five_days_ago = now - timedelta(days=5)

    job_open = Job(
        org_id=org_a,
        title="Backend Engineer",
        department="Engineering",
        description="Build APIs",
        status="open",
        created_at=t_ten_days_ago,
    )
    job_closed = Job(
        org_id=org_a,
        title="Product Designer",
        department="Design",
        description="Design UI",
        status="closed",
        created_at=t_ten_days_ago,
    )
    job_archived = Job(
        org_id=org_a,
        title="Archived Role",
        department="Ops",
        description="Ignore me",
        status="closed",
        archived_at=now,
        created_at=t_ten_days_ago,
    )
    c1 = Candidate(
        org_id=org_a,
        full_name="Alice Hired",
        email="alice@example.com",
        created_at=t_ten_days_ago,
    )
    c2 = Candidate(
        org_id=org_a,
        full_name="Bob Rejected",
        email="bob@example.com",
        created_at=t_ten_days_ago,
    )
    db_session.add_all([job_open, job_closed, job_archived, c1, c2])
    db_session.flush()

    # Two resumes for c1 on job_open (must not double count c1) + 1 resume for c2 + 1 on archived job
    db_session.add_all(
        [
            Resume(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c1.id,
                original_filename="alice-v1.pdf",
                storage_key=f"k/{uuid.uuid4().hex}",
                file_size=1024,
                sha256_hash="a" * 64,
                processing_status="completed",
                created_at=t_ten_days_ago,
            ),
            Resume(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c1.id,
                original_filename="alice-v2.pdf",
                storage_key=f"k/{uuid.uuid4().hex}",
                file_size=1024,
                sha256_hash="b" * 64,
                processing_status="completed",
                created_at=t_ten_days_ago,
            ),
            Resume(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c2.id,
                original_filename="bob.pdf",
                storage_key=f"k/{uuid.uuid4().hex}",
                file_size=1024,
                sha256_hash="c" * 64,
                processing_status="completed",
                created_at=t_ten_days_ago,
            ),
            Resume(
                org_id=org_a,
                job_id=job_archived.id,
                candidate_id=c2.id,
                original_filename="bob-arch.pdf",
                storage_key=f"k/{uuid.uuid4().hex}",
                file_size=1024,
                sha256_hash="d" * 64,
                processing_status="completed",
                created_at=t_ten_days_ago,
            ),
        ]
    )

    # Applications & history (c1 shortlisted twice, moved to interview, selected, hired after 5 days)
    db_session.add_all(
        [
            CandidateApplication(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c1.id,
                status="hired",
                created_at=t_ten_days_ago,
                updated_at=t_five_days_ago,
            ),
            CandidateApplication(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c2.id,
                status="rejected",
                created_at=t_ten_days_ago,
                updated_at=t_five_days_ago,
            ),
            CandidateApplicationHistory(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c1.id,
                previous_status="new",
                new_status="shortlisted",
                action="shortlist_added",
                recruiter_user_id=user_a,
                created_at=t_ten_days_ago + timedelta(days=1),
            ),
            CandidateApplicationHistory(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c1.id,
                previous_status="shortlisted",
                new_status="new",
                action="shortlist_removed",
                recruiter_user_id=user_a,
                created_at=t_ten_days_ago + timedelta(days=2),
            ),
            CandidateApplicationHistory(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c1.id,
                previous_status="new",
                new_status="shortlisted",
                action="shortlist_added",
                recruiter_user_id=user_a,
                created_at=t_ten_days_ago + timedelta(days=3),
            ),
            CandidateApplicationHistory(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c1.id,
                previous_status="shortlisted",
                new_status="interview",
                action="move_to_interview",
                recruiter_user_id=user_a,
                created_at=t_ten_days_ago + timedelta(days=4),
            ),
            CandidateApplicationHistory(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c1.id,
                previous_status="interview",
                new_status="selected",
                action="select",
                recruiter_user_id=user_a,
                created_at=t_five_days_ago - timedelta(hours=2),
            ),
            CandidateApplicationHistory(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c1.id,
                previous_status="selected",
                new_status="hired",
                action="hire",
                recruiter_user_id=user_a,
                created_at=t_five_days_ago,
            ),
            CandidateApplicationHistory(
                org_id=org_a,
                job_id=job_open.id,
                candidate_id=c2.id,
                previous_status="new",
                new_status="rejected",
                action="reject",
                recruiter_user_id=user_a,
                created_at=t_five_days_ago,
            ),
        ]
    )

    iv1 = Interview(
        org_id=org_a,
        job_id=job_open.id,
        candidate_id=c1.id,
        interviewer_user_id=user_a,
        title="Tech Round",
        interview_round="technical",
        interview_type="video",
        scheduled_at=t_five_days_ago,
        duration_minutes=60,
        status="completed",
    )
    iv2 = Interview(
        org_id=org_a,
        job_id=job_open.id,
        candidate_id=c2.id,
        interviewer_user_id=user_a,
        title="Screen Cancelled",
        interview_round="screening",
        interview_type="phone",
        scheduled_at=now + timedelta(days=1),
        duration_minutes=30,
        status="cancelled",
    )
    db_session.add_all([iv1, iv2])
    db_session.flush()

    db_session.add(
        InterviewFeedback(
            org_id=org_a,
            interview_id=iv1.id,
            reviewer_user_id=user_a,
            technical_skills_rating=5,
            communication_rating=4,
            problem_solving_rating=5,
            overall_rating=5,
            recommendation="strong_hire",
        )
    )
    db_session.commit()

    # Overview checks (archived job excluded!)
    ov = client.get("/api/v1/analytics/overview", headers=headers_a).json()
    assert ov["total_jobs"] == 2
    assert ov["active_jobs"] == 1
    assert ov["closed_jobs"] == 1
    assert ov["total_candidates"] == 2
    assert ov["total_resumes"] == 3
    assert ov["total_interviews"] == 2
    assert ov["completed_interviews"] == 1
    assert ov["hired_candidates"] == 1
    assert ov["time_to_hire_sample_size"] == 1
    assert 4.9 <= ov["avg_time_to_hire_days"] <= 5.1

    # Funnel deduplication checks
    fn = client.get("/api/v1/analytics/hiring-funnel", headers=headers_a).json()
    stage_map = {s["stage"]: s for s in fn["stages"]}
    assert fn["entered_workflow"] == 2
    assert stage_map["shortlisted"]["count"] == 1  # deduplicated despite 2x shortlist!
    assert stage_map["interview"]["count"] == 1
    assert stage_map["selected"]["count"] == 1
    assert stage_map["hired"]["count"] == 1
    assert stage_map["rejected"]["count"] == 1
    assert stage_map["hired"]["conversion_from_entered_pct"] == 50.0

    # Job performance checks
    jp = client.get("/api/v1/analytics/jobs", headers=headers_a).json()
    assert jp["total"] == 2
    backend_row = next(r for r in jp["items"] if r["title"] == "Backend Engineer")
    assert backend_row["candidates_count"] == 2
    assert backend_row["shortlisted_count"] == 1
    assert backend_row["interviewed_count"] == 2  # c1 + c2 both have interview records!
    assert backend_row["hired_count"] == 1
    assert backend_row["shortlist_rate_pct"] == 50.0
    assert backend_row["hire_rate_pct"] == 50.0

    # Interview analytics
    iv_a = client.get("/api/v1/analytics/interviews", headers=headers_a).json()
    assert iv_a["total_interviews"] == 2
    assert iv_a["completed_count"] == 1
    assert iv_a["cancelled_count"] == 1
    assert iv_a["completion_rate_pct"] == 50.0
    assert iv_a["feedback_count"] == 1
    assert iv_a["averages"]["overall"] == 5.0
    assert iv_a["recommendations"] == [{"key": "strong_hire", "count": 1}]

    # Trends
    tr = client.get("/api/v1/analytics/trends?granularity=day", headers=headers_a).json()
    assert sum(p["count"] for p in tr["candidates"]) == 2
    assert sum(p["count"] for p in tr["interviews"]) == 2
    assert sum(p["count"] for p in tr["hires"]) == 1

    # Org B sees strictly zero of Org A's data
    ov_b = client.get("/api/v1/analytics/overview", headers=headers_b).json()
    assert ov_b["total_jobs"] == 0
    assert ov_b["total_candidates"] == 0
    assert ov_b["total_interviews"] == 0
