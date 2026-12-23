from __future__ import annotations

import math
import uuid

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import require_job_manager
from app.db.session import get_db
from app.models import User
from app.repositories.template_repository import TemplateRepository
from app.schemas.template import (
    TemplateCategory,
    TemplateCreate,
    TemplateListResponse,
    TemplateRead,
    TemplateRenderRequest,
    TemplateRenderResponse,
    TemplateUpdate,
)
from app.services.template_service import TemplateService

router = APIRouter(prefix="/templates", tags=["templates"])


def get_template_service(db: Session = Depends(get_db)) -> TemplateService:
    return TemplateService(TemplateRepository(db))


@router.post(
    "",
    response_model=TemplateRead,
    status_code=status.HTTP_201_CREATED,
)
def create_template(
    payload: TemplateCreate,
    current_user: User = Depends(require_job_manager),
    service: TemplateService = Depends(get_template_service),
) -> TemplateRead:
    template = service.create_template(
        current_user=current_user, payload=payload
    )
    return TemplateRead.from_template(template)


@router.get("", response_model=TemplateListResponse)
def list_templates(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    category: TemplateCategory | None = Query(default=None),
    search: str | None = Query(default=None, max_length=200),
    current_user: User = Depends(require_job_manager),
    service: TemplateService = Depends(get_template_service),
) -> TemplateListResponse:
    items, total = service.list_templates(
        current_user=current_user,
        page=page,
        page_size=page_size,
        category=category,
        search=search,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return TemplateListResponse(
        items=[TemplateRead.from_template(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.get("/{template_id}", response_model=TemplateRead)
def get_template(
    template_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: TemplateService = Depends(get_template_service),
) -> TemplateRead:
    template = service.get_template(
        current_user=current_user, template_id=template_id
    )
    return TemplateRead.from_template(template)


@router.patch("/{template_id}", response_model=TemplateRead)
def update_template(
    template_id: uuid.UUID,
    payload: TemplateUpdate,
    current_user: User = Depends(require_job_manager),
    service: TemplateService = Depends(get_template_service),
) -> TemplateRead:
    template = service.update_template(
        current_user=current_user,
        template_id=template_id,
        payload=payload,
    )
    return TemplateRead.from_template(template)


@router.post(
    "/{template_id}/duplicate",
    response_model=TemplateRead,
    status_code=status.HTTP_201_CREATED,
)
def duplicate_template(
    template_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: TemplateService = Depends(get_template_service),
) -> TemplateRead:
    clone = service.duplicate_template(
        current_user=current_user, template_id=template_id
    )
    return TemplateRead.from_template(clone)


@router.delete(
    "/{template_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_template(
    template_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: TemplateService = Depends(get_template_service),
) -> Response:
    service.delete_template(
        current_user=current_user, template_id=template_id
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{template_id}/render",
    response_model=TemplateRenderResponse,
)
def render_template(
    template_id: uuid.UUID,
    payload: TemplateRenderRequest,
    current_user: User = Depends(require_job_manager),
    service: TemplateService = Depends(get_template_service),
) -> TemplateRenderResponse:
    rendered = service.render_template(
        current_user=current_user,
        template_id=template_id,
        payload=payload,
    )
    return TemplateRenderResponse(**rendered)
