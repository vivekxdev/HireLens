from __future__ import annotations

import uuid

from app.models import Template, User
from app.repositories.template_repository import TemplateRepository
from app.schemas.template import (
    ALLOWED_EMAIL_PLACEHOLDERS,
    TemplateCreate,
    TemplateRenderRequest,
    TemplateUpdate,
    extract_placeholders,
    render_safe_template,
)


class TemplateNotFoundError(Exception):
    """Raised when a template is not found in the user's organization."""


class TemplateValidationError(Exception):
    """Raised when template metadata or placeholders are invalid."""


class TemplateService:
    def __init__(self, repository: TemplateRepository) -> None:
        self.repository = repository

    def _validate_category_rules(
        self, *, category: str, subject: str | None, content: str
    ) -> None:
        if category == "email":
            if not subject or not subject.strip():
                raise TemplateValidationError(
                    "Email templates require a subject line."
                )
            placeholders = extract_placeholders(f"{subject}\n{content}")
            unknown = [
                p for p in placeholders if p not in ALLOWED_EMAIL_PLACEHOLDERS
            ]
            if unknown:
                raise TemplateValidationError(
                    f"Unsupported email placeholders: {', '.join(unknown)}"
                )

    def create_template(
        self, *, current_user: User, payload: TemplateCreate
    ) -> Template:
        self._validate_category_rules(
            category=payload.category,
            subject=payload.subject,
            content=payload.content,
        )
        template = Template(
            org_id=current_user.org_id,
            created_by_user_id=current_user.id,
            name=payload.name,
            category=payload.category,
            description=payload.description,
            subject=payload.subject if payload.category == "email" else None,
            content=payload.content,
            template_metadata=dict(payload.metadata or {}),
        )
        return self.repository.create(template)

    def list_templates(
        self,
        *,
        current_user: User,
        page: int = 1,
        page_size: int = 20,
        category: str | None = None,
        search: str | None = None,
    ) -> tuple[list[Template], int]:
        return self.repository.list_templates(
            org_id=current_user.org_id,
            page=page,
            page_size=page_size,
            category=category,
            search=search,
        )

    def get_template(
        self, *, current_user: User, template_id: uuid.UUID
    ) -> Template:
        template = self.repository.get_by_id(
            current_user.org_id, template_id
        )
        if template is None:
            raise TemplateNotFoundError("Template not found")
        return template

    def update_template(
        self,
        *,
        current_user: User,
        template_id: uuid.UUID,
        payload: TemplateUpdate,
    ) -> Template:
        template = self.get_template(
            current_user=current_user, template_id=template_id
        )
        updates = payload.model_dump(exclude_unset=True)
        next_category = updates.get("category") or template.category
        next_subject = (
            updates["subject"] if "subject" in updates else template.subject
        )
        next_content = (
            updates["content"]
            if "content" in updates and updates["content"] is not None
            else template.content
        )

        self._validate_category_rules(
            category=next_category,
            subject=next_subject,
            content=next_content,
        )

        if "name" in updates and updates["name"] is not None:
            template.name = updates["name"]
        template.category = next_category
        if "description" in updates:
            template.description = updates["description"]
        template.subject = next_subject if next_category == "email" else None
        template.content = next_content
        if "metadata" in updates and updates["metadata"] is not None:
            template.template_metadata = dict(updates["metadata"])

        return self.repository.save(template)

    def duplicate_template(
        self, *, current_user: User, template_id: uuid.UUID
    ) -> Template:
        original = self.get_template(
            current_user=current_user, template_id=template_id
        )
        suffix = " (Copy)"
        base_name = original.name[: 200 - len(suffix)]
        clone = Template(
            org_id=current_user.org_id,
            created_by_user_id=current_user.id,
            name=f"{base_name}{suffix}",
            category=original.category,
            description=original.description,
            subject=original.subject,
            content=original.content,
            template_metadata=dict(original.template_metadata or {}),
        )
        return self.repository.create(clone)

    def delete_template(
        self, *, current_user: User, template_id: uuid.UUID
    ) -> None:
        template = self.get_template(
            current_user=current_user, template_id=template_id
        )
        self.repository.delete(template)

    def render_template(
        self,
        *,
        current_user: User,
        template_id: uuid.UUID,
        payload: TemplateRenderRequest,
    ) -> dict[str, object]:
        template = self.get_template(
            current_user=current_user, template_id=template_id
        )
        combined = f"{template.subject or ''}\n{template.content}"
        found = extract_placeholders(combined)
        unknown = [
            p for p in found if p not in ALLOWED_EMAIL_PLACEHOLDERS
        ]
        rendered_subject = (
            render_safe_template(template.subject, payload.values)
            if template.subject is not None
            else None
        )
        rendered_content = render_safe_template(
            template.content, payload.values
        )
        return {
            "template_id": template.id,
            "rendered_subject": rendered_subject,
            "rendered_content": rendered_content,
            "used_placeholders": found,
            "unknown_placeholders": unknown,
        }
