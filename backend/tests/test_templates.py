from alembic import command
from sqlalchemy import inspect

from auth_helpers import register_and_verify


def _register_and_login(client, email: str, org_name: str, password: str = "StrongPass!123"):
    reg = register_and_verify(
        client, email=email, password=password, organization_name=org_name
    )
    login = client.post("/auth/login", json={"email": email, "password": password})
    assert login.status_code == 200
    return reg, {"Authorization": f"Bearer {login.json()['access_token']}"}


def test_templates_migration_roundtrip(alembic_config, test_engine):
    try:
        command.downgrade(alembic_config, "0007_interviews_and_feedback")
        assert "templates" not in set(inspect(test_engine).get_table_names())
    finally:
        command.upgrade(alembic_config, "head")
    assert "templates" in set(inspect(test_engine).get_table_names())


def test_templates_crud_filters_duplicate_and_render(client):
    _, headers = _register_and_login(client, "tpl-a@example.com", "Template Org A")

    # Create job description template
    jd = client.post(
        "/api/v1/templates",
        json={
            "name": "Senior Backend JD",
            "category": "job_description",
            "description": "Reusable backend role template",
            "content": "We are looking for a Senior Backend Engineer skilled in Python and PostgreSQL.",
            "metadata": {
                "department": "Engineering",
                "required_skills": ["Python", "PostgreSQL"],
            },
        },
        headers=headers,
    )
    assert jd.status_code == 201
    jd_id = jd.json()["id"]

    # Create email template with valid placeholders
    em = client.post(
        "/api/v1/templates",
        json={
            "name": "Interview Invite",
            "category": "email",
            "subject": "Interview invitation for {{job_title}}",
            "content": (
                "Hi {{candidate_name}}, your interview is on {{interview_date}} "
                "at {{interview_time}}. Best, {{recruiter_name}}."
            ),
        },
        headers=headers,
    )
    assert em.status_code == 201
    em_data = em.json()
    assert set(em_data["placeholders"]) == {
        "job_title",
        "candidate_name",
        "interview_date",
        "interview_time",
        "recruiter_name",
    }

    # Create interview template
    iv = client.post(
        "/api/v1/templates",
        json={
            "name": "System Design Scorecard",
            "category": "interview",
            "content": "1. Requirements clarification\n2. Architecture\n3. Scaling",
            "metadata": {"interview_round": "system_design", "duration_minutes": 60},
        },
        headers=headers,
    )
    assert iv.status_code == 201

    # List & filter & search
    assert client.get("/api/v1/templates", headers=headers).json()["total"] == 3
    email_list = client.get("/api/v1/templates?category=email", headers=headers).json()
    assert email_list["total"] == 1
    assert "candidate_name" in email_list["allowed_email_placeholders"]

    search_res = client.get("/api/v1/templates?search=Scorecard", headers=headers).json()
    assert search_res["total"] == 1

    # Safe render
    rendered = client.post(
        f"/api/v1/templates/{em_data['id']}/render",
        json={
            "values": {
                "candidate_name": "Ada Lovelace",
                "job_title": "Backend Engineer",
                "interview_date": "Jan 15, 2027",
                "interview_time": "2:00 PM UTC",
                "recruiter_name": "Grace Hopper",
            }
        },
        headers=headers,
    )
    assert rendered.status_code == 200
    r_data = rendered.json()
    assert r_data["rendered_subject"] == "Interview invitation for Backend Engineer"
    assert "Ada Lovelace" in r_data["rendered_content"]
    assert r_data["unknown_placeholders"] == []

    # Update template
    upd = client.patch(
        f"/api/v1/templates/{jd_id}",
        json={"name": "Senior Backend JD v2"},
        headers=headers,
    )
    assert upd.status_code == 200
    assert upd.json()["name"] == "Senior Backend JD v2"

    # Duplicate template
    dup = client.post(f"/api/v1/templates/{jd_id}/duplicate", headers=headers)
    assert dup.status_code == 201
    dup_id = dup.json()["id"]
    assert dup.json()["name"] == "Senior Backend JD v2 (Copy)"
    assert dup_id != jd_id

    # Delete duplicate
    delete_res = client.delete(f"/api/v1/templates/{dup_id}", headers=headers)
    assert delete_res.status_code == 204
    assert client.get(f"/api/v1/templates/{dup_id}", headers=headers).status_code == 404


def test_email_template_validation_and_cross_org_isolation(client):
    assert client.get("/api/v1/templates").status_code == 401
    _, headers_a = _register_and_login(client, "tpla@example.com", "Tpl Org A")
    _, headers_b = _register_and_login(client, "tplb@example.com", "Tpl Org B")

    # Missing subject rejected
    no_subj = client.post(
        "/api/v1/templates",
        json={"name": "Bad Email", "category": "email", "content": "Hello {{candidate_name}}"},
        headers=headers_a,
    )
    assert no_subj.status_code == 422

    # Unknown placeholder rejected
    bad_ph = client.post(
        "/api/v1/templates",
        json={
            "name": "Unsafe Email",
            "category": "email",
            "subject": "Hi",
            "content": "Hello {{secret_token}}",
        },
        headers=headers_a,
    )
    assert bad_ph.status_code == 422

    # Valid template in Org A is invisible to Org B
    created = client.post(
        "/api/v1/templates",
        json={
            "name": "Private Template",
            "category": "job_description",
            "content": "Confidential role description.",
        },
        headers=headers_a,
    ).json()

    assert client.get("/api/v1/templates", headers=headers_b).json()["total"] == 0
    assert client.get(f"/api/v1/templates/{created['id']}", headers=headers_b).status_code == 404
    assert client.patch(f"/api/v1/templates/{created['id']}", json={"name": "Nope"}, headers=headers_b).status_code == 404
    assert client.delete(f"/api/v1/templates/{created['id']}", headers=headers_b).status_code == 404
    assert client.post(f"/api/v1/templates/{created['id']}/duplicate", headers=headers_b).status_code == 404
