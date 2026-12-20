from __future__ import annotations

from app.ai.services.pii import (
    ADDRESS_MARKER,
    EMAIL_MARKER,
    NAME_MARKER,
    PHONE_MARKER,
    URL_MARKER,
    separate_pii,
)


def test_pii_separation_redacts_direct_identifiers_and_preserves_professional_data():
    resume = (
        "Jane Doe\n"
        "jane.doe@example.com\n"
        "+1 (555) 123-4567\n"
        "123 Main Street, Springfield, IL\n"
        "https://www.linkedin.com/in/jane-doe\n"
        "\n"
        "Professional Summary\n"
        "Backend engineer with 6 years of Python experience.\n"
        "\n"
        "Work Experience\n"
        "Acme Corp | Senior Backend Engineer | Jan 2020 - Present\n"
        "Built REST APIs with FastAPI and PostgreSQL.\n"
        "Improved checkout latency by 40%.\n"
        "\n"
        "Education\n"
        "State University - B.Tech in Computer Science, 2019\n"
    )

    result = separate_pii(resume)

    assert result.contact.full_name == "Jane Doe"
    assert result.contact.email == "jane.doe@example.com"
    assert result.contact.phone == "+1 (555) 123-4567"
    assert result.contact.address == "123 Main Street, Springfield, IL"
    assert result.redaction_counts == {
        "email": 1,
        "url": 1,
        "phone": 1,
        "address": 1,
        "name": 1,
    }

    for marker in (NAME_MARKER, EMAIL_MARKER, PHONE_MARKER, ADDRESS_MARKER, URL_MARKER):
        assert marker in result.redacted_text
    for sensitive in (
        "Jane Doe",
        "jane.doe@example.com",
        "+1 (555) 123-4567",
        "123 Main Street",
        "linkedin.com/in/jane-doe",
    ):
        assert sensitive not in result.redacted_text
    for professional in (
        "Backend engineer with 6 years of Python experience.",
        "Acme Corp | Senior Backend Engineer | Jan 2020 - Present",
        "Built REST APIs with FastAPI and PostgreSQL.",
        "Improved checkout latency by 40%.",
        "State University - B.Tech in Computer Science, 2019",
    ):
        assert professional in result.redacted_text


def test_pii_separation_is_deterministic_and_does_not_mutate_source():
    original = (
        "Name: Priya Nair\n"
        "priya@example.org\n"
        "Phone: +91 98765 43210\n"
        "Address: 42 Lake View Road\n"
        "Skills: Python, SQL\n"
    )
    snapshot = original
    first = separate_pii(original)
    second = separate_pii(original)

    assert original == snapshot
    assert first == second
    assert first.contact.full_name == "Priya Nair"
    assert first.contact.email == "priya@example.org"
    assert first.contact.phone == "+91 98765 43210"
    assert "Priya Nair" not in first.redacted_text
    assert "priya@example.org" not in first.redacted_text
    assert "Python, SQL" in first.redacted_text


def test_pii_separation_handles_missing_contact_information_without_false_positives():
    resume = (
        "Professional Summary\n"
        "Python engineer with 5 years of experience.\n"
        "2019 - 2023\n"
        "Skills: Python, Docker, PostgreSQL\n"
    )
    result = separate_pii(resume)

    assert result.contact.full_name is None
    assert result.contact.email is None
    assert result.contact.phone is None
    assert result.contact.address is None
    assert result.redacted_text == resume
    assert result.redaction_counts == {}


def test_phone_redaction_does_not_consume_numbers_on_following_line():
    resume = "Jane Doe\n+1 (555) 123-4567\n123 Main Street\nPython Engineer"
    result = separate_pii(resume)

    assert result.contact.phone == "+1 (555) 123-4567"
    assert result.contact.address == "123 Main Street"
    assert f"{PHONE_MARKER}\n{ADDRESS_MARKER}" in result.redacted_text
    assert "Python Engineer" in result.redacted_text


def test_email_redaction_with_surrounding_punctuation_does_not_leak_addresses():
    resume = (
        "Contact: alice@example.com.\n"
        "Alternate: (bob@example.org), carol@example.net; dave@example.io\n"
        "Backup: (erin@example.co.uk).\n"
        "Skills: Python, SQL\n"
    )

    result = separate_pii(resume)

    assert result.contact.email == "alice@example.com"
    assert result.redaction_counts == {"email": 5}
    assert result.redacted_text == (
        "Contact: [REDACTED_EMAIL].\n"
        "Alternate: ([REDACTED_EMAIL]), [REDACTED_EMAIL]; [REDACTED_EMAIL]\n"
        "Backup: ([REDACTED_EMAIL]).\n"
        "Skills: Python, SQL\n"
    )
    for email in (
        "alice@example.com",
        "bob@example.org",
        "carol@example.net",
        "dave@example.io",
        "erin@example.co.uk",
    ):
        assert email not in result.redacted_text


def test_labeled_name_and_links_are_redacted():
    resume = (
        "Full Name: Alex Morgan\n"
        "Portfolio: https://alex.example.dev\n"
        "www.github.com/alexmorgan\n"
        "Built distributed systems in Python.\n"
    )
    result = separate_pii(resume)

    assert result.contact.full_name == "Alex Morgan"
    assert "Alex Morgan" not in result.redacted_text
    assert "alex.example.dev" not in result.redacted_text
    assert "github.com/alexmorgan" not in result.redacted_text
    assert "Built distributed systems in Python." in result.redacted_text
