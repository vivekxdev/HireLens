from __future__ import annotations

import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models import Template
from app.repositories._like import escape_like


class TemplateRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def create(self, template: Template) -> Template:
        self.db.add(template)
        try:
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return self.get_by_id(template.org_id, template.id) or template

    def get_by_id(
        self, org_id: uuid.UUID, template_id: uuid.UUID
    ) -> Template | None:
        return self.db.scalar(
            select(Template)
            .where(Template.id == template_id, Template.org_id == org_id)
            .options(selectinload(Template.created_by))
        )

    def list_templates(
        self,
        *,
        org_id: uuid.UUID,
        page: int = 1,
        page_size: int = 20,
        category: str | None = None,
        search: str | None = None,
    ) -> tuple[list[Template], int]:
        filters = [Template.org_id == org_id]
        if category:
            filters.append(Template.category == category)
        if search:
            escaped = escape_like(search)
            if escaped:
                pattern = f"%{escaped}%"
                filters.append(
                    or_(
                        Template.name.ilike(pattern, escape="\\"),
                        Template.description.ilike(pattern, escape="\\"),
                        Template.content.ilike(pattern, escape="\\"),
                    )
                )

        total = int(
            self.db.scalar(
                select(func.count(Template.id)).where(*filters)
            )
            or 0
        )
        items = list(
            self.db.scalars(
                select(Template)
                .where(*filters)
                .options(selectinload(Template.created_by))
                .order_by(Template.updated_at.desc(), Template.id.asc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        return items, total

    def save(self, template: Template) -> Template:
        self.db.add(template)
        try:
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return self.get_by_id(template.org_id, template.id) or template

    def delete(self, template: Template) -> None:
        self.db.delete(template)
        try:
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
