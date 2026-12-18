from __future__ import annotations

import logging
import uuid
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, Field, ValidationError

from app.ai.schemas.resume_profile import ResumeProfile

if TYPE_CHECKING:
    from app.models import ResumeExtraction

logger = logging.getLogger(__name__)

ExtractionStatus = Literal[
    "not_started",
    "pending",
    "processing",
    "completed",
    "failed",
]


class ResumeExtractionRead(BaseModel):
    resume_id: uuid.UUID
    extraction_status: ExtractionStatus
    structured_profile: ResumeProfile | None = None
    model_name: str | None = None
    prompt_version: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    total_tokens: int | None = None
    estimated_cost: Decimal | None = Field(
        default=None,
        description=(
            "Estimated USD cost calculated from configured rates and provider-reported "
            "tokens. This is an estimate, not actual provider billing."
        ),
    )
    processing_duration_ms: int | None = None
    attempt_number: int | None = None
    error_category: str | None = None
    processing_timestamp: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @classmethod
    def from_extraction(
        cls,
        resume_id: uuid.UUID,
        extraction: ResumeExtraction | None,
    ) -> ResumeExtractionRead:
        if extraction is None:
            return cls(resume_id=resume_id, extraction_status="not_started")

        structured_profile: ResumeProfile | None = None
        if extraction.extraction_status == "completed" and extraction.structured_data:
            try:
                structured_profile = ResumeProfile.model_validate(
                    extraction.structured_data
                )
            except ValidationError:
                logger.error(
                    "Stored resume extraction data failed schema validation "
                    "extraction_id=%s",
                    extraction.id,
                )

        return cls(
            resume_id=resume_id,
            extraction_status=extraction.extraction_status,
            structured_profile=structured_profile,
            model_name=extraction.model_name,
            prompt_version=extraction.prompt_version,
            input_tokens=extraction.input_tokens,
            output_tokens=extraction.output_tokens,
            total_tokens=extraction.total_tokens,
            estimated_cost=extraction.estimated_cost,
            processing_duration_ms=extraction.processing_duration_ms,
            attempt_number=extraction.attempt_number,
            error_category=extraction.error_category,
            processing_timestamp=extraction.updated_at or extraction.created_at,
            created_at=extraction.created_at,
            updated_at=extraction.updated_at,
        )
