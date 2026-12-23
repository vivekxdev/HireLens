from datetime import datetime, timedelta, timezone
import uuid

from alembic import command
from sqlalchemy import inspect

from auth_helpers import register_and_verify
from app.models import Candidate, Job, Organization, User


def _register_and_login(client, email: str, org_name: str, password: str = "StrongPass!123"):
    reg = register_and_verify(
        client, email=email, password=password, organization_name=org_name
    )
    login = client.post("/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200
    token = login.json()["access_token"]
    return reg, {"Authorization": f"Bearer {token}"}


def _seed_job_and_candidate(db_session, org_id: str, job_title: str = "Backend Engineer", candidate_name: str = "Ada Lovelace"):
    org_uuid = uuid.UUID(org_id)
    job = Job(
        org_id=org_uuid,
        title=job_title,
        description="Build reliable services.",
        status="open",
    )
    candidate = Candidate(
        org_id=org_uuid,
        full_name=candidate_name,
        email=f"{candidate_name.lower().replace(' ', '.')}.{uuid.uuid4().hex[:6]}@example.com",
    )
    db_session.add_all([job, candidate])
    db_session.commit()
    db_session.refresh(job)
    db_session.refresh(candidate)
    return job, candidate


def _future_iso(hours: int = 24) -> str:
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat()


def _past_iso(hours: int = 24) -> str:
    return (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()


def test_interviews_migration_roundtrip(alembic_config, test_engine):
    try:
        command.downgrade(alembic_config, "0006_recruiter_workflow")
        tables_after_down = set(inspect(test_engine).get_table_names())
        assert "interviews" not in tables_after_down
        assert "interview_feedback" not in tables_after_down
    finally:
        command.upgrade(alembic_config, "head")
    tables_after_up = set(inspect(test_engine).get_table_names())
    assert {"interviews", "interview_feedback"} <= tables_after_up


def test_interview_crud_filters_and_related_lists(client, db_session):
    admin, headers = _register_and_login(client, "admin@acme.example.com", "Acme Corp")
    rec_res = client.post(
        "/users",
        json={"email": "recruiter@acme.example.com", "password": "StrongPass!123", "role": "recruiter"},
        headers=headers,
    )
    assert rec_res.status_code == 201
    recruiter_id = rec_res.json()["id"]

    job, candidate = _seed_job_and_candidate(db_session, admin["org_id"])

    # Members endpoint returns both org users
    members_res = client.get("/api/v1/interviews/members", headers=headers)
    assert members_res.status_code == 200
    assert len(members_res.json()) == 2

    # Schedule upcoming interview
    create_res = client.post(
        "/api/v1/interviews",
        json={
            "candidate_id": str(candidate.id),
            "job_id": str(job.id),
            "title": "Technical Deep Dive",
            "interview_round": "technical",
            "interview_type": "video",
            "scheduled_at": _future_iso(48),
            "duration_minutes": 60,
            "interviewer_user_id": recruiter_id,
            "location_or_link": "https://meet.example.com/abc",
            "notes": "Focus on API design and PostgreSQL.",
        },
        headers=headers,
    )
    assert create_res.status_code == 201
    created = create_res.json()
    interview_id = created["id"]
    assert created["status"] == "scheduled"
    assert created["candidate_name"] == "Ada Lovelace"
    assert created["job_title"] == "Backend Engineer"
    assert created["interviewer_email"] == "recruiter@acme.example.com"
    assert created["feedback_count"] == 0

    # Schedule past interview
    past_res = client.post(
        "/api/v1/interviews",
        json={
            "candidate_id": str(candidate.id),
            "job_id": str(job.id),
            "title": "Initial Screening",
            "interview_round": "screening",
            "interview_type": "phone",
            "scheduled_at": _past_iso(24),
            "duration_minutes": 30,
        },
        headers=headers,
    )
    assert past_res.status_code == 201

    # List all / upcoming / past / round / search
    all_res = client.get("/api/v1/interviews", headers=headers)
    assert all_res.status_code == 200
    assert all_res.json()["total"] == 2

    upcoming_res = client.get("/api/v1/interviews?scope=upcoming", headers=headers)
    assert upcoming_res.status_code == 200
    assert upcoming_res.json()["total"] == 1
    assert upcoming_res.json()["items"][0]["id"] == interview_id

    past_list_res = client.get("/api/v1/interviews?scope=past", headers=headers)
    assert past_list_res.status_code == 200
    assert past_list_res.json()["total"] == 1

    round_res = client.get("/api/v1/interviews?interview_round=technical", headers=headers)
    assert round_res.status_code == 200
    assert round_res.json()["total"] == 1

    search_res = client.get("/api/v1/interviews?search=Ada", headers=headers)
    assert search_res.status_code == 200
    assert search_res.json()["total"] == 2

    # Candidate & job scoped interview lists
    cand_list = client.get(f"/api/v1/candidates/{candidate.id}/interviews", headers=headers)
    assert cand_list.status_code == 200
    assert cand_list.json()["total"] == 2

    job_list = client.get(f"/api/v1/jobs/{job.id}/interviews", headers=headers)
    assert job_list.status_code == 200
    assert job_list.json()["total"] == 2

    # Get detail
    detail_res = client.get(f"/api/v1/interviews/{interview_id}", headers=headers)
    assert detail_res.status_code == 200
    assert detail_res.json()["feedback"] == []

    # Reschedule / update
    new_time = _future_iso(72)
    upd_res = client.patch(
        f"/api/v1/interviews/{interview_id}",
        json={"title": "Technical Deep Dive v2", "duration_minutes": 90, "scheduled_at": new_time},
        headers=headers,
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["title"] == "Technical Deep Dive v2"
    assert upd_res.json()["duration_minutes"] == 90

    # Cancel interview with reason
    cancel_res = client.post(
        f"/api/v1/interviews/{interview_id}/cancel",
        json={"reason": "Candidate requested reschedule"},
        headers=headers,
    )
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "cancelled"
    assert cancel_res.json()["cancellation_reason"] == "Candidate requested reschedule"

    # Cannot modify cancelled interview
    bad_upd = client.patch(
        f"/api/v1/interviews/{interview_id}",
        json={"title": "Should fail"},
        headers=headers,
    )
    assert bad_upd.status_code == 422

    # Cannot transition cancelled -> completed
    bad_status = client.patch(
        f"/api/v1/interviews/{interview_id}/status",
        json={"status": "completed"},
        headers=headers,
    )
    assert bad_status.status_code == 422


def test_feedback_submission_duplicate_prevention_and_history(client, db_session):
    admin, admin_headers = _register_and_login(client, "admin2@acme.example.com", "Acme Two")
    rec_res = client.post(
        "/users",
        json={"email": "rec2@acme.example.com", "password": "StrongPass!123", "role": "recruiter"},
        headers=admin_headers,
    )
    assert rec_res.status_code == 201
    rec_login = client.post("/auth/login", json={"email": "rec2@acme.example.com", "password": "StrongPass!123"})
    rec_headers = {"Authorization": f"Bearer {rec_login.json()['access_token']}"}

    job, candidate = _seed_job_and_candidate(db_session, admin["org_id"])
    created = client.post(
        "/api/v1/interviews",
        json={
            "candidate_id": str(candidate.id),
            "job_id": str(job.id),
            "title": "System Design Round",
            "interview_round": "system_design",
            "interview_type": "panel",
            "scheduled_at": _future_iso(12),
            "duration_minutes": 60,
        },
        headers=admin_headers,
    ).json()
    interview_id = created["id"]

    # Complete interview
    comp = client.patch(
        f"/api/v1/interviews/{interview_id}/status",
        json={"status": "completed"},
        headers=admin_headers,
    )
    assert comp.status_code == 200
    assert comp.json()["status"] == "completed"

    # Admin submits feedback
    fb_payload = {
        "technical_skills_rating": 5,
        "communication_rating": 4,
        "problem_solving_rating": 5,
        "overall_rating": 5,
        "strengths": "Clear distributed systems reasoning",
        "weaknesses": "Could dive deeper into monitoring",
        "comments": "Strong hire recommendation.",
        "recommendation": "strong_hire",
    }
    fb_res = client.post(
        f"/api/v1/interviews/{interview_id}/feedback",
        json=fb_payload,
        headers=admin_headers,
    )
    assert fb_res.status_code == 201
    fb_id = fb_res.json()["id"]
    assert fb_res.json()["reviewer_email"] == "admin2@acme.example.com"

    # Duplicate feedback from same reviewer blocked with 409
    dup_res = client.post(
        f"/api/v1/interviews/{interview_id}/feedback",
        json=fb_payload,
        headers=admin_headers,
    )
    assert dup_res.status_code == 409

    # Different reviewer in same org can submit feedback
    rec_fb = client.post(
        f"/api/v1/interviews/{interview_id}/feedback",
        json={
            "technical_skills_rating": 4,
            "communication_rating": 5,
            "problem_solving_rating": 4,
            "overall_rating": 4,
            "strengths": "Strong collaboration",
            "recommendation": "hire",
        },
        headers=rec_headers,
    )
    assert rec_fb.status_code == 201

    # List & get feedback
    list_res = client.get(f"/api/v1/interviews/{interview_id}/feedback", headers=admin_headers)
    assert list_res.status_code == 200
    assert list_res.json()["total"] == 2

    one_res = client.get(f"/api/v1/interviews/{interview_id}/feedback/{fb_id}", headers=admin_headers)
    assert one_res.status_code == 200
    assert one_res.json()["recommendation"] == "strong_hire"

    # Detail includes feedback entries
    detail_res = client.get(f"/api/v1/interviews/{interview_id}", headers=admin_headers)
    assert detail_res.status_code == 200
    assert detail_res.json()["feedback_count"] == 2
    assert len(detail_res.json()["feedback"]) == 2


def test_validation_and_feedback_blocked_on_cancelled(client, db_session):
    admin, headers = _register_and_login(client, "admin3@acme.example.com", "Acme Three")
    job, candidate = _seed_job_and_candidate(db_session, admin["org_id"])

    # Missing timezone rejected
    no_tz = client.post(
        "/api/v1/interviews",
        json={
            "candidate_id": str(candidate.id),
            "job_id": str(job.id),
            "title": "Naive DT",
            "scheduled_at": "2027-01-10T10:00:00",
        },
        headers=headers,
    )
    assert no_tz.status_code == 422

    # Invalid duration rejected
    bad_dur = client.post(
        "/api/v1/interviews",
        json={
            "candidate_id": str(candidate.id),
            "job_id": str(job.id),
            "title": "Too short",
            "scheduled_at": _future_iso(10),
            "duration_minutes": 5,
        },
        headers=headers,
    )
    assert bad_dur.status_code == 422

    # Create then cancel -> feedback blocked with 422
    created = client.post(
        "/api/v1/interviews",
        json={
            "candidate_id": str(candidate.id),
            "job_id": str(job.id),
            "title": "To Cancel",
            "scheduled_at": _future_iso(10),
        },
        headers=headers,
    ).json()
    client.post(f"/api/v1/interviews/{created['id']}/cancel", headers=headers)

    blocked_fb = client.post(
        f"/api/v1/interviews/{created['id']}/feedback",
        json={
            "technical_skills_rating": 3,
            "communication_rating": 3,
            "problem_solving_rating": 3,
            "overall_rating": 3,
            "recommendation": "neutral",
        },
        headers=headers,
    )
    assert blocked_fb.status_code == 422

    # Rating out of range rejected
    bad_rating = client.post(
        f"/api/v1/interviews/{created['id']}/feedback",
        json={
            "technical_skills_rating": 6,
            "communication_rating": 3,
            "problem_solving_rating": 3,
            "overall_rating": 3,
            "recommendation": "neutral",
        },
        headers=headers,
    )
    assert bad_rating.status_code == 422


def test_cross_organization_isolation_and_auth(client, db_session):
    assert client.get("/api/v1/interviews").status_code == 401

    org_a, headers_a = _register_and_login(client, "orga@example.com", "Org A")
    org_b, headers_b = _register_and_login(client, "orgb@example.com", "Org B")
    job_a, cand_a = _seed_job_and_candidate(db_session, org_a["org_id"], "Role A", "Alice A")
    job_b, cand_b = _seed_job_and_candidate(db_session, org_b["org_id"], "Role B", "Bob B")

    # Org B cannot schedule interview for Org A's candidate or job
    cross_create = client.post(
        "/api/v1/interviews",
        json={
            "candidate_id": str(cand_a.id),
            "job_id": str(job_b.id),
            "title": "Cross Org Attempt",
            "scheduled_at": _future_iso(12),
        },
        headers=headers_b,
    )
    assert cross_create.status_code == 422

    # Org A creates interview
    int_a = client.post(
        "/api/v1/interviews",
        json={
            "candidate_id": str(cand_a.id),
            "job_id": str(job_a.id),
            "title": "Org A Interview",
            "scheduled_at": _future_iso(12),
        },
        headers=headers_a,
    ).json()

    # Org B cannot see, update, cancel, or submit feedback on Org A's interview
    assert client.get("/api/v1/interviews", headers=headers_b).json()["total"] == 0
    assert client.get(f"/api/v1/interviews/{int_a['id']}", headers=headers_b).status_code == 404
    assert client.patch(f"/api/v1/interviews/{int_a['id']}", json={"title": "Nope"}, headers=headers_b).status_code == 404
    assert client.post(f"/api/v1/interviews/{int_a['id']}/cancel", headers=headers_b).status_code == 404
    assert client.get(f"/api/v1/candidates/{cand_a.id}/interviews", headers=headers_b).status_code == 404
    assert client.get(f"/api/v1/jobs/{job_a.id}/interviews", headers=headers_b).status_code == 404
    assert client.get(f"/api/v1/interviews/{int_a['id']}/feedback", headers=headers_b).status_code == 404
    assert (
        client.post(
            f"/api/v1/interviews/{int_a['id']}/feedback",
            json={
                "technical_skills_rating": 4,
                "communication_rating": 4,
                "problem_solving_rating": 4,
                "overall_rating": 4,
                "recommendation": "hire",
            },
            headers=headers_b,
        ).status_code
        == 404
    )

    # Org B members endpoint only returns Org B users
    members_b = client.get("/api/v1/interviews/members", headers=headers_b).json()
    assert [m["email"] for m in members_b] == ["orgb@example.com"]
