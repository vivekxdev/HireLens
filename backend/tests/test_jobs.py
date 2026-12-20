import time
import uuid

import pytest
from sqlalchemy import select

from app.models import Job, JobRequirement

PASSWORD = "correct-horse-battery"
JOBS_BASE = "/api/v1/jobs"


def _register(
    client,
    *,
    email: str = "admin@acme.example.com",
    password: str = PASSWORD,
    organization_name: str = "Acme",
):
    response = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": password,
            "organization_name": organization_name,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _login(
    client,
    email: str = "admin@acme.example.com",
    password: str = PASSWORD,
) -> str:
    response = client.post(
        "/auth/login",
        json={"email": email, "password": password},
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
    password: str = PASSWORD,
):
    response = client.post(
        "/users",
        headers=_headers(admin_token),
        json={"email": email, "password": password, "role": "recruiter"},
    )
    assert response.status_code == 201, response.text
    return response.json(), _login(client, email, password)


def _job_payload(**overrides):
    payload = {
        "title": "Senior Backend Engineer",
        "description": "Build and maintain HireLens APIs.",
        "department": "Engineering",
        "location": "Remote",
        "employment_type": "full_time",
        "experience_min": 3,
        "experience_max": 6,
        "status": "open",
        "required_skills": [
            {"name": "Python", "category": "language", "weight": 5},
            {"name": "PostgreSQL", "category": "database", "weight": 4},
        ],
        "preferred_skills": [
            {"name": "Docker", "category": "tool", "weight": 2},
        ],
    }
    payload.update(overrides)
    return payload


def _create_job(client, token: str, **overrides):
    response = client.post(
        JOBS_BASE,
        headers=_headers(token),
        json=_job_payload(**overrides),
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_recruiter_creates_job_with_skills_in_own_org(client, db_session):
    org_admin = _register(client)
    admin_token = _login(client)
    recruiter, recruiter_token = _create_recruiter(client, admin_token)

    payload = _job_payload()
    response = client.post(
        JOBS_BASE,
        headers=_headers(recruiter_token),
        json=payload,
    )
    assert response.status_code == 201, response.text
    body = response.json()

    assert set(body) == {
        "id",
        "org_id",
        "created_by_user_id",
        "title",
        "description",
        "department",
        "location",
        "employment_type",
        "experience_min",
        "experience_max",
        "education_min_level",
        "required_certifications",
        "status",
        "is_anonymized",
        "required_skills",
        "preferred_skills",
        "created_at",
        "updated_at",
    }
    assert body["org_id"] == org_admin["org_id"]
    assert body["created_by_user_id"] == recruiter["id"]
    assert body["title"] == payload["title"]
    assert body["description"] == payload["description"]
    assert body["department"] == "Engineering"
    assert body["location"] == "Remote"
    assert body["employment_type"] == "full_time"
    assert body["experience_min"] == 3
    assert body["experience_max"] == 6
    assert body["status"] == "open"
    assert body["is_anonymized"] is False
    assert body["required_skills"] == [
        {"name": "PostgreSQL", "category": "database", "weight": 4},
        {"name": "Python", "category": "language", "weight": 5},
    ]
    assert body["preferred_skills"] == [
        {"name": "Docker", "category": "tool", "weight": 2},
    ]

    job = db_session.get(Job, uuid.UUID(body["id"]))
    assert job is not None
    requirements = db_session.scalars(
        select(JobRequirement).where(JobRequirement.job_id == job.id)
    ).all()
    assert {
        (
            requirement.skill,
            requirement.category,
            requirement.requirement_type,
            requirement.weight,
            requirement.org_id,
        )
        for requirement in requirements
    } == {
        ("Python", "language", "must_have", 5, job.org_id),
        ("PostgreSQL", "database", "must_have", 4, job.org_id),
        ("Docker", "tool", "nice_to_have", 2, job.org_id),
    }


def test_job_credentials_persist_on_create_update_and_clear(client, db_session):
    _register(client)
    token = _login(client)

    created = _create_job(
        client,
        token,
        education_min_level="master",
        required_certifications=["  AWS Certified  ", "CKA"],
    )
    assert created["education_min_level"] == "master"
    assert created["required_certifications"] == ["AWS Certified", "CKA"]

    db_job = db_session.get(Job, uuid.UUID(created["id"]))
    assert db_job is not None
    assert db_job.education_min_level == "master"
    assert db_job.required_certifications == ["AWS Certified", "CKA"]

    updated = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
        json={
            "education_min_level": "bachelor",
            "required_certifications": ["CKA"],
        },
    )
    assert updated.status_code == 200, updated.text
    updated_body = updated.json()
    assert updated_body["education_min_level"] == "bachelor"
    assert updated_body["required_certifications"] == ["CKA"]

    db_session.expire_all()
    db_job = db_session.get(Job, uuid.UUID(created["id"]))
    assert db_job is not None
    assert db_job.education_min_level == "bachelor"
    assert db_job.required_certifications == ["CKA"]

    cleared = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
        json={
            "education_min_level": None,
            "required_certifications": [],
        },
    )
    assert cleared.status_code == 200, cleared.text
    cleared_body = cleared.json()
    assert cleared_body["education_min_level"] is None
    assert cleared_body["required_certifications"] == []

    db_session.expire_all()
    db_job = db_session.get(Job, uuid.UUID(created["id"]))
    assert db_job is not None
    assert db_job.education_min_level is None
    assert db_job.required_certifications == []


def test_admin_can_create_minimal_job_with_defaults(client):
    _register(client)
    token = _login(client)

    response = client.post(
        JOBS_BASE,
        headers=_headers(token),
        json={"title": "  Backend Engineer  ", "description": "  Build APIs  "},
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["title"] == "Backend Engineer"
    assert body["description"] == "Build APIs"
    assert body["department"] is None
    assert body["location"] is None
    assert body["employment_type"] is None
    assert body["experience_min"] is None
    assert body["experience_max"] is None
    assert body["education_min_level"] is None
    assert body["required_certifications"] == []
    assert body["status"] == "open"
    assert body["is_anonymized"] is False
    assert body["required_skills"] == []
    assert body["preferred_skills"] == []
    assert body["created_at"]
    assert body["updated_at"]


@pytest.mark.parametrize(
    ("overrides", "expected_fragment"),
    [
        ({"title": ""}, "blank"),
        ({"title": "   "}, "blank"),
        ({"title": None}, "cannot be null"),
        ({"title": "x" * 201}, "200"),
        ({"description": "   "}, "blank"),
        ({"description": None}, "cannot be null"),
        ({"experience_min": -1}, "greater than or equal to 0"),
        ({"experience_max": -1}, "greater than or equal to 0"),
        ({"experience_min": 5, "experience_max": 2}, "experience_max"),
        ({"status": "paused"}, "'open' or 'closed'"),
        ({"employment_type": "gig"}, "full_time"),
        ({"required_skills": [{"name": "Python"}, {"name": "python"}]}, "Duplicate skill"),
        (
            {
                "required_skills": [{"name": "Python"}],
                "preferred_skills": [{"name": "PYTHON"}],
            },
            "Duplicate skill",
        ),
        ({"required_skills": [{"name": "   "}]}, "blank"),
        ({"required_skills": [{"name": "Python", "weight": 0}]}, "greater than or equal to 1"),
        ({"required_skills": [{"name": "Python", "weight": -2}]}, "greater than or equal to 1"),
        ({"required_skills": [{"name": "x" * 101}]}, "at most 100"),
        ({"required_skills": [{"name": "Python", "category": "y" * 101}]}, "at most 100"),
        ({"department": "x" * 101}, "at most 100"),
        ({"location": "x" * 151}, "at most 150"),
        ({"education_min_level": "phd"}, "education_min_level"),
        ({"required_certifications": None}, "cannot be null"),
        ({"required_certifications": "AWS Certified"}, "valid list"),
        ({"required_certifications": ["   "]}, "must not be blank"),
        ({"required_certifications": ["CKA", " cka "]}, "Duplicate certification name"),
        ({"required_certifications": ["x" * 151]}, "at most 150"),
        (
            {"required_certifications": [f"Cert {index}" for index in range(51)]},
            "at most 50",
        ),
        ({"org_id": str(uuid.uuid4())}, "Extra inputs"),
        ({"organization_id": str(uuid.uuid4())}, "Extra inputs"),
    ],
)
def test_create_job_rejects_invalid_payloads(client, overrides, expected_fragment):
    _register(client)
    token = _login(client)
    response = client.post(
        JOBS_BASE,
        headers=_headers(token),
        json=_job_payload(**overrides),
    )
    assert response.status_code == 422, response.text
    assert expected_fragment.lower() in response.text.lower()


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("post", JOBS_BASE),
        ("get", JOBS_BASE),
        ("get", f"{JOBS_BASE}/{uuid.uuid4()}"),
        ("patch", f"{JOBS_BASE}/{uuid.uuid4()}"),
        ("delete", f"{JOBS_BASE}/{uuid.uuid4()}"),
    ],
)
def test_jobs_endpoints_require_authentication(client, method, path):
    kwargs = {}
    if method == "post":
        kwargs["json"] = _job_payload()
    elif method == "patch":
        kwargs["json"] = {"title": "New Title"}
    response = getattr(client, method)(path, **kwargs)
    assert response.status_code == 401


def test_jobs_reject_invalid_token(client):
    response = client.get(JOBS_BASE, headers=_headers("not-a-jwt"))
    assert response.status_code == 401


def test_list_jobs_is_scoped_to_organization(client):
    _register(
        client,
        email="admin@org-a.example.com",
        organization_name="Org A",
    )
    token_a = _login(client, "admin@org-a.example.com")
    _register(
        client,
        email="admin@org-b.example.com",
        organization_name="Org B",
    )
    token_b = _login(client, "admin@org-b.example.com")

    job_a1 = _create_job(client, token_a, title="A Job One")
    job_a2 = _create_job(client, token_a, title="A Job Two")
    job_b = _create_job(client, token_b, title="B Job One")

    response = client.get(JOBS_BASE, headers=_headers(token_a))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 2
    assert body["page"] == 1
    assert body["page_size"] == 20
    assert body["total_pages"] == 1
    assert body["has_next"] is False
    assert body["has_previous"] is False
    assert {item["id"] for item in body["items"]} == {job_a1["id"], job_a2["id"]}
    assert job_b["id"] not in {item["id"] for item in body["items"]}
    assert all(item["org_id"] == job_a1["org_id"] for item in body["items"])

    response_b = client.get(JOBS_BASE, headers=_headers(token_b))
    assert response_b.status_code == 200
    body_b = response_b.json()
    assert body_b["total"] == 1
    assert [item["id"] for item in body_b["items"]] == [job_b["id"]]


def test_list_jobs_pagination_is_stable_and_complete(client):
    _register(client)
    token = _login(client)
    created_ids = {
        _create_job(client, token, title=f"Job {index}")["id"]
        for index in range(5)
    }

    collected: list[str] = []
    for page in (1, 2, 3):
        response = client.get(
            JOBS_BASE,
            headers=_headers(token),
            params={"page": page, "page_size": 2},
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["page"] == page
        assert body["page_size"] == 2
        assert body["total"] == 5
        assert body["total_pages"] == 3
        assert body["has_next"] is (page < 3)
        assert body["has_previous"] is (page > 1)
        collected.extend(item["id"] for item in body["items"])

    assert len(collected) == 5
    assert set(collected) == created_ids

    first = client.get(
        JOBS_BASE,
        headers=_headers(token),
        params={"page": 1, "page_size": 2},
    ).json()
    repeat = client.get(
        JOBS_BASE,
        headers=_headers(token),
        params={"page": 1, "page_size": 2},
    ).json()
    assert [item["id"] for item in repeat["items"]] == [
        item["id"] for item in first["items"]
    ]

    beyond = client.get(
        JOBS_BASE,
        headers=_headers(token),
        params={"page": 4, "page_size": 2},
    ).json()
    assert beyond["items"] == []
    assert beyond["total"] == 5
    assert beyond["total_pages"] == 3
    assert beyond["has_next"] is False
    assert beyond["has_previous"] is True


@pytest.mark.parametrize(
    "params",
    [
        {"page": 0},
        {"page": -1},
        {"page_size": 0},
        {"page_size": 101},
        {"sort_by": "description"},
        {"sort_order": "sideways"},
        {"status": "paused"},
    ],
)
def test_list_jobs_rejects_invalid_query_params(client, params):
    _register(client)
    token = _login(client)
    response = client.get(JOBS_BASE, headers=_headers(token), params=params)
    assert response.status_code == 422


def test_list_jobs_search_filter_and_sort(client):
    _register(client)
    token = _login(client)
    _create_job(
        client,
        token,
        title="Senior Python Engineer",
        department="Engineering",
        status="open",
    )
    _create_job(
        client,
        token,
        title="Python Developer",
        department="Engineering",
        status="closed",
    )
    _create_job(
        client,
        token,
        title="Sales Manager",
        department="Sales",
        status="open",
    )
    _create_job(
        client,
        token,
        title="Frontend Designer",
        department="Design",
        status="closed",
    )

    search = client.get(
        JOBS_BASE,
        headers=_headers(token),
        params={"search": "  PYTHON  "},
    )
    assert search.status_code == 200, search.text
    assert search.json()["total"] == 2
    assert {item["title"] for item in search.json()["items"]} == {
        "Senior Python Engineer",
        "Python Developer",
    }

    by_status = client.get(
        JOBS_BASE,
        headers=_headers(token),
        params={"status": "open"},
    )
    assert by_status.status_code == 200
    assert {item["title"] for item in by_status.json()["items"]} == {
        "Senior Python Engineer",
        "Sales Manager",
    }

    by_department = client.get(
        JOBS_BASE,
        headers=_headers(token),
        params={"department": "engineering"},
    )
    assert by_department.status_code == 200
    assert {item["title"] for item in by_department.json()["items"]} == {
        "Senior Python Engineer",
        "Python Developer",
    }

    combined = client.get(
        JOBS_BASE,
        headers=_headers(token),
        params={"status": "open", "department": "Engineering"},
    )
    assert combined.status_code == 200
    assert combined.json()["total"] == 1
    assert [item["title"] for item in combined.json()["items"]] == [
        "Senior Python Engineer"
    ]

    ascending = client.get(
        JOBS_BASE,
        headers=_headers(token),
        params={"sort_by": "title", "sort_order": "asc"},
    )
    assert ascending.status_code == 200
    assert [item["title"] for item in ascending.json()["items"]] == sorted(
        [
            "Senior Python Engineer",
            "Python Developer",
            "Sales Manager",
            "Frontend Designer",
        ]
    )


def test_list_jobs_search_escapes_like_wildcards(client):
    _register(client)
    token = _login(client)
    percent_job = _create_job(client, token, title="100% Remote Engineer")
    _create_job(client, token, title="100X Remote Engineer")
    underscore_job = _create_job(client, token, title="Node_JS Developer")
    _create_job(client, token, title="NodeXJS Developer")

    percent = client.get(
        JOBS_BASE,
        headers=_headers(token),
        params={"search": "%"},
    )
    assert percent.status_code == 200
    assert [item["id"] for item in percent.json()["items"]] == [percent_job["id"]]

    underscore = client.get(
        JOBS_BASE,
        headers=_headers(token),
        params={"search": "_"},
    )
    assert underscore.status_code == 200
    assert [item["id"] for item in underscore.json()["items"]] == [
        underscore_job["id"]
    ]


def test_get_job_returns_full_details_and_skills(client):
    _register(client)
    token = _login(client)
    created = _create_job(client, token)

    response = client.get(f"{JOBS_BASE}/{created['id']}", headers=_headers(token))
    assert response.status_code == 200, response.text
    assert response.json() == created


def test_get_nonexistent_and_invalid_job_ids(client):
    _register(client)
    token = _login(client)
    missing = uuid.uuid4()

    response = client.get(f"{JOBS_BASE}/{missing}", headers=_headers(token))
    assert response.status_code == 404
    assert response.json() == {"detail": "Job not found"}

    invalid = client.get(f"{JOBS_BASE}/not-a-uuid", headers=_headers(token))
    assert invalid.status_code == 422


def test_cross_org_get_returns_404_without_leaking_data(client):
    _register(
        client,
        email="admin@org-a.example.com",
        organization_name="Org A",
    )
    token_a = _login(client, "admin@org-a.example.com")
    _register(
        client,
        email="admin@org-b.example.com",
        organization_name="Org B",
    )
    token_b = _login(client, "admin@org-b.example.com")
    job_a = _create_job(client, token_a, title="Secret Org A Role")

    response = client.get(f"{JOBS_BASE}/{job_a['id']}", headers=_headers(token_b))
    assert response.status_code == 404
    assert response.json() == {"detail": "Job not found"}
    assert "Secret Org A Role" not in response.text


def test_patch_job_partially_updates_fields_and_preserves_omitted(client):
    _register(client)
    token = _login(client)
    created = _create_job(client, token)
    time.sleep(0.05)

    response = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
        json={"title": "  Staff Backend Engineer  "},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["title"] == "Staff Backend Engineer"
    for field in (
        "description",
        "department",
        "location",
        "employment_type",
        "experience_min",
        "experience_max",
        "status",
        "is_anonymized",
        "required_skills",
        "preferred_skills",
        "org_id",
        "created_by_user_id",
        "created_at",
    ):
        assert body[field] == created[field]
    assert body["updated_at"] > created["updated_at"]


def test_patch_job_updates_scalar_fields_and_status(client):
    _register(client)
    token = _login(client)
    created = _create_job(client, token)

    response = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
        json={
            "description": "Own the backend platform.",
            "department": "Platform",
            "location": "Bengaluru",
            "employment_type": "contract",
            "experience_min": 2,
            "experience_max": 4,
            "status": "closed",
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["title"] == created["title"]
    assert body["description"] == "Own the backend platform."
    assert body["department"] == "Platform"
    assert body["location"] == "Bengaluru"
    assert body["employment_type"] == "contract"
    assert body["experience_min"] == 2
    assert body["experience_max"] == 4
    assert body["status"] == "closed"
    assert body["required_skills"] == created["required_skills"]
    assert body["preferred_skills"] == created["preferred_skills"]


def test_patch_job_explicit_null_clears_optional_fields(client):
    _register(client)
    token = _login(client)
    created = _create_job(client, token)

    response = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
        json={
            "department": None,
            "location": None,
            "employment_type": None,
            "experience_min": None,
            "experience_max": None,
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    for field in (
        "department",
        "location",
        "employment_type",
        "experience_min",
        "experience_max",
    ):
        assert body[field] is None
    assert body["title"] == created["title"]
    assert body["required_skills"] == created["required_skills"]
    assert body["preferred_skills"] == created["preferred_skills"]


def test_patch_job_updates_skills_partially_and_validates_duplicates(client):
    _register(client)
    token = _login(client)
    created = _create_job(client, token)

    required_updated = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
        json={
            "required_skills": [
                {"name": "FastAPI", "category": "framework", "weight": 5},
                {"name": "Redis", "weight": 3},
            ]
        },
    )
    assert required_updated.status_code == 200, required_updated.text
    body = required_updated.json()
    assert body["required_skills"] == [
        {"name": "FastAPI", "category": "framework", "weight": 5},
        {"name": "Redis", "category": None, "weight": 3},
    ]
    assert body["preferred_skills"] == [
        {"name": "Docker", "category": "tool", "weight": 2}
    ]
    assert body["department"] == created["department"]

    preferred_updated = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
        json={
            "preferred_skills": [
                {"name": "Docker", "category": "tool", "weight": 4},
                {"name": "Kubernetes", "category": "platform", "weight": 1},
            ]
        },
    )
    assert preferred_updated.status_code == 200, preferred_updated.text
    body = preferred_updated.json()
    assert body["required_skills"] == [
        {"name": "FastAPI", "category": "framework", "weight": 5},
        {"name": "Redis", "category": None, "weight": 3},
    ]
    assert body["preferred_skills"] == [
        {"name": "Docker", "category": "tool", "weight": 4},
        {"name": "Kubernetes", "category": "platform", "weight": 1},
    ]

    cleared = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
        json={"required_skills": []},
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["required_skills"] == []
    assert cleared.json()["preferred_skills"] == [
        {"name": "Docker", "category": "tool", "weight": 4},
        {"name": "Kubernetes", "category": "platform", "weight": 1},
    ]

    conflict = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
        json={"required_skills": [{"name": "docker"}]},
    )
    assert conflict.status_code == 422, conflict.text
    assert "Duplicate skill" in conflict.text

    current = client.get(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
    ).json()
    assert current["required_skills"] == []
    assert current["preferred_skills"] == [
        {"name": "Docker", "category": "tool", "weight": 4},
        {"name": "Kubernetes", "category": "platform", "weight": 1},
    ]


@pytest.mark.parametrize(
    ("payload", "expected_fragment"),
    [
        ({}, "At least one field"),
        ({"title": None}, "cannot be null"),
        ({"title": "   "}, "blank"),
        ({"title": "x" * 201}, "at most 200"),
        ({"description": "   "}, "blank"),
        ({"description": None}, "cannot be null"),
        ({"status": "paused"}, "'open' or 'closed'"),
        ({"status": None}, "cannot be null"),
        ({"employment_type": "gig"}, "full_time"),
        ({"experience_min": -1}, "greater than or equal to 0"),
        ({"experience_min": 10, "experience_max": 5}, "experience_max"),
        ({"experience_max": 2}, "experience_max"),
        ({"required_skills": None}, "cannot be null"),
        (
            {"required_skills": [{"name": "Python"}, {"name": "python"}]},
            "Duplicate skill",
        ),
        ({"required_skills": [{"name": "Python", "weight": 0}]}, "greater than or equal to 1"),
        ({"education_min_level": "phd"}, "education_min_level"),
        ({"required_certifications": None}, "cannot be null"),
        ({"required_certifications": ["   "]}, "must not be blank"),
        ({"required_certifications": ["CKA", "cka"]}, "Duplicate certification name"),
        ({"org_id": str(uuid.uuid4())}, "Extra inputs"),
        ({"is_anonymized": True}, "Extra inputs"),
    ],
)
def test_patch_job_rejects_invalid_updates_without_changes(
    client, payload, expected_fragment
):
    _register(client)
    token = _login(client)
    created = _create_job(client, token)

    response = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
        json=payload,
    )
    assert response.status_code == 422, response.text
    assert expected_fragment.lower() in response.text.lower()

    unchanged = client.get(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(token),
    ).json()
    assert unchanged == created


def test_patch_and_delete_nonexistent_job_return_404(client):
    _register(client)
    token = _login(client)
    missing = uuid.uuid4()

    patch = client.patch(
        f"{JOBS_BASE}/{missing}",
        headers=_headers(token),
        json={"title": "Updated"},
    )
    assert patch.status_code == 404
    assert patch.json() == {"detail": "Job not found"}

    delete = client.delete(f"{JOBS_BASE}/{missing}", headers=_headers(token))
    assert delete.status_code == 404
    assert delete.json() == {"detail": "Job not found"}


def test_cross_org_update_is_denied_and_does_not_modify(client):
    _register(
        client,
        email="admin@org-a.example.com",
        organization_name="Org A",
    )
    token_a = _login(client, "admin@org-a.example.com")
    _register(
        client,
        email="admin@org-b.example.com",
        organization_name="Org B",
    )
    token_b = _login(client, "admin@org-b.example.com")
    job_a = _create_job(client, token_a)

    response = client.patch(
        f"{JOBS_BASE}/{job_a['id']}",
        headers=_headers(token_b),
        json={"title": "Hijacked"},
    )
    assert response.status_code == 404
    assert response.json() == {"detail": "Job not found"}

    fetched = client.get(
        f"{JOBS_BASE}/{job_a['id']}",
        headers=_headers(token_a),
    )
    assert fetched.status_code == 200
    assert fetched.json() == job_a


def test_delete_job_soft_archives_and_preserves_requirements(client, db_session):
    _register(client)
    token = _login(client)
    job_a = _create_job(client, token, title="Job To Archive")
    job_b = _create_job(client, token, title="Job To Keep")

    response = client.delete(f"{JOBS_BASE}/{job_a['id']}", headers=_headers(token))
    assert response.status_code == 204
    assert response.content == b""

    fetched = client.get(f"{JOBS_BASE}/{job_a['id']}", headers=_headers(token))
    assert fetched.status_code == 404
    assert client.patch(
        f"{JOBS_BASE}/{job_a['id']}",
        headers=_headers(token),
        json={"title": "Rename Archived"},
    ).status_code == 404
    assert client.delete(
        f"{JOBS_BASE}/{job_a['id']}", headers=_headers(token)
    ).status_code == 404

    listed = client.get(JOBS_BASE, headers=_headers(token))
    assert listed.status_code == 200
    body = listed.json()
    assert body["total"] == 1
    assert [item["id"] for item in body["items"]] == [job_b["id"]]

    db_job = db_session.get(Job, uuid.UUID(job_a["id"]))
    assert db_job is not None
    assert db_job.archived_at is not None
    requirements = db_session.scalars(
        select(JobRequirement).where(JobRequirement.job_id == db_job.id)
    ).all()
    assert {
        (requirement.skill, requirement.requirement_type, requirement.weight)
        for requirement in requirements
    } == {
        ("Python", "must_have", 5),
        ("PostgreSQL", "must_have", 4),
        ("Docker", "nice_to_have", 2),
    }


def test_cross_org_delete_is_denied_and_job_remains_active(client, db_session):
    _register(
        client,
        email="admin@org-a.example.com",
        organization_name="Org A",
    )
    token_a = _login(client, "admin@org-a.example.com")
    _register(
        client,
        email="admin@org-b.example.com",
        organization_name="Org B",
    )
    token_b = _login(client, "admin@org-b.example.com")
    job_a = _create_job(client, token_a)

    response = client.delete(f"{JOBS_BASE}/{job_a['id']}", headers=_headers(token_b))
    assert response.status_code == 404
    assert response.json() == {"detail": "Job not found"}

    fetched = client.get(f"{JOBS_BASE}/{job_a['id']}", headers=_headers(token_a))
    assert fetched.status_code == 200
    db_job = db_session.get(Job, uuid.UUID(job_a["id"]))
    assert db_job is not None
    assert db_job.archived_at is None


def test_request_supplied_organization_id_cannot_override_ownership(client):
    org_admin = _register(
        client,
        email="admin@org-a.example.com",
        organization_name="Org A",
    )
    token_a = _login(client, "admin@org-a.example.com")
    org_b_admin = _register(
        client,
        email="admin@org-b.example.com",
        organization_name="Org B",
    )

    for field in ("org_id", "organization_id"):
        created = client.post(
            JOBS_BASE,
            headers=_headers(token_a),
            json=_job_payload(**{field: org_b_admin["org_id"]}),
        )
        assert created.status_code == 422, created.text

    job = _create_job(client, token_a)
    assert job["org_id"] == org_admin["org_id"]

    for field in ("org_id", "organization_id"):
        patched = client.patch(
            f"{JOBS_BASE}/{job['id']}",
            headers=_headers(token_a),
            json={field: org_b_admin["org_id"]},
        )
        assert patched.status_code == 422, patched.text

    assert client.get(
        JOBS_BASE, headers=_headers(token_a)
    ).json()["total"] == 1


def test_recruiter_can_update_and_archive_job(client):
    _register(client)
    admin_token = _login(client)
    _recruiter, recruiter_token = _create_recruiter(client, admin_token)
    created = _create_job(client, recruiter_token)

    updated = client.patch(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(recruiter_token),
        json={"title": "Updated By Recruiter", "status": "closed"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["title"] == "Updated By Recruiter"
    assert updated.json()["status"] == "closed"

    archived = client.delete(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(recruiter_token),
    )
    assert archived.status_code == 204
    assert client.get(
        f"{JOBS_BASE}/{created['id']}",
        headers=_headers(recruiter_token),
    ).status_code == 404
