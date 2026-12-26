from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy.exc import IntegrityError

from app.models import Interview, InterviewFeedback, User
from app.repositories.interview_repository import InterviewRepository
from app.schemas.interview import (
    InterviewCreate,
    InterviewFeedbackCreate,
    InterviewStatusUpdate,
    InterviewUpdate,
)
from app.services.audit_service import record_audit_log
from app.services.notification_service import emit_notifications_in_tx

ALLOWED_INTERVIEW_TRANSITIONS: dict[str, frozenset[str]] = {
    "scheduled": frozenset({"completed", "cancelled", "no_show"}),
    "completed": frozenset(),
    "cancelled": frozenset(),
    "no_show": frozenset(),
}

FEEDBACK_ALLOWED_STATUSES = frozenset({"scheduled", "completed"})


class InterviewNotFoundError(Exception):
    """Raised when an interview or related feedback record is not found."""


class InterviewValidationError(Exception):
    """Raised when interview state transition or input is invalid."""


class InterviewFeedbackConflictError(Exception):
    """Raised when duplicate feedback is submitted by the same reviewer."""


class InterviewService:
    def __init__(self, repository: InterviewRepository) -> None:
        self.repository = repository

    def list_members(self, current_user: User) -> list[User]:
        return self.repository.list_org_members(current_user.org_id)

    def create_interview(
        self, *, current_user: User, payload: InterviewCreate
    ) -> Interview:
        job = self.repository.get_active_job(
            current_user.org_id, payload.job_id
        )
        if job is None:
            raise InterviewValidationError(
                "Active job not found in your organization"
            )

        candidate = self.repository.get_candidate(
            current_user.org_id, payload.candidate_id
        )
        if candidate is None:
            raise InterviewValidationError(
                "Candidate not found in your organization"
            )

        interviewer_id = payload.interviewer_user_id or current_user.id
        if payload.interviewer_user_id is not None:
            interviewer = self.repository.get_org_user(
                current_user.org_id, payload.interviewer_user_id
            )
            if interviewer is None:
                raise InterviewValidationError(
                    "Interviewer not found in your organization"
                )
            interviewer_id = interviewer.id

        interview = Interview(
            org_id=current_user.org_id,
            candidate_id=candidate.id,
            job_id=job.id,
            interviewer_user_id=interviewer_id,
            created_by_user_id=current_user.id,
            title=payload.title,
            interview_round=payload.interview_round,
            interview_type=payload.interview_type,
            scheduled_at=payload.scheduled_at,
            duration_minutes=payload.duration_minutes,
            status="scheduled",
            location_or_link=payload.location_or_link,
            notes=payload.notes,
        )
        self.repository.db.add(interview)
        self.repository.db.flush()
        candidate_label = candidate.full_name or "Candidate"
        emit_notifications_in_tx(
            self.repository.db,
            org_id=current_user.org_id,
            actor_user_id=current_user.id,
            recipient_user_ids=[interviewer_id],
            notification_type="interview_scheduled",
            title="Interview scheduled",
            message=(
                f"'{interview.title}' ({interview.interview_round.replace('_', ' ')}) "
                f"scheduled for {candidate_label} — {job.title}."
            ),
            related_entity_type="interview",
            related_entity_id=interview.id,
            action_url="/interviews",
            dedupe_key=f"interview:{interview.id}:scheduled",
        )
        record_audit_log(
            self.repository.db,
            org_id=current_user.org_id,
            actor_user_id=current_user.id,
            action="interview.created",
            entity_type="interview",
            entity_id=interview.id,
            metadata={
                "candidate_id": candidate.id,
                "job_id": job.id,
                "round": interview.interview_round,
            },
        )
        try:
            self.repository.db.commit()
        except Exception:
            self.repository.db.rollback()
            raise
        return self.repository.get_by_id(interview.org_id, interview.id) or interview

    def get_interview(
        self, *, current_user: User, interview_id: uuid.UUID
    ) -> tuple[Interview, list[InterviewFeedback]]:
        interview = self.repository.get_by_id(
            current_user.org_id, interview_id
        )
        if interview is None:
            raise InterviewNotFoundError("Interview not found")
        feedback = self.repository.list_feedback(
            current_user.org_id, interview.id
        )
        return interview, feedback

    def list_interviews(
        self,
        *,
        current_user: User,
        page: int = 1,
        page_size: int = 20,
        search: str | None = None,
        status: str | None = None,
        interview_round: str | None = None,
        interview_type: str | None = None,
        job_id: uuid.UUID | None = None,
        candidate_id: uuid.UUID | None = None,
        interviewer_user_id: uuid.UUID | None = None,
        scope: str = "all",
        date_from: datetime | None = None,
        date_to: datetime | None = None,
        sort_by: str = "scheduled_at",
        sort_order: str = "asc",
    ) -> tuple[list[Interview], int]:
        return self.repository.list_interviews(
            org_id=current_user.org_id,
            page=page,
            page_size=page_size,
            search=search,
            status=status,
            interview_round=interview_round,
            interview_type=interview_type,
            job_id=job_id,
            candidate_id=candidate_id,
            interviewer_user_id=interviewer_user_id,
            scope=scope,
            date_from=date_from,
            date_to=date_to,
            sort_by=sort_by,
            sort_order=sort_order,
        )

    def list_candidate_interviews(
        self,
        *,
        current_user: User,
        candidate_id: uuid.UUID,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Interview], int]:
        if (
            self.repository.get_candidate(current_user.org_id, candidate_id)
            is None
        ):
            raise InterviewNotFoundError("Candidate not found")
        return self.repository.list_interviews(
            org_id=current_user.org_id,
            candidate_id=candidate_id,
            page=page,
            page_size=page_size,
            sort_by="scheduled_at",
            sort_order="desc",
        )

    def list_job_interviews(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[Interview], int]:
        if self.repository.get_job(current_user.org_id, job_id) is None:
            raise InterviewNotFoundError("Job not found")
        return self.repository.list_interviews(
            org_id=current_user.org_id,
            job_id=job_id,
            page=page,
            page_size=page_size,
            sort_by="scheduled_at",
            sort_order="asc",
        )

    def update_interview(
        self,
        *,
        current_user: User,
        interview_id: uuid.UUID,
        payload: InterviewUpdate,
    ) -> Interview:
        interview = self.repository.get_by_id(
            current_user.org_id, interview_id
        )
        if interview is None:
            raise InterviewNotFoundError("Interview not found")

        if interview.status != "scheduled":
            raise InterviewValidationError(
                f"Cannot modify or reschedule an interview with status '{interview.status}'"
            )

        previous_interviewer_id = interview.interviewer_user_id
        previous_scheduled_at = interview.scheduled_at
        previous_location = interview.location_or_link

        updates = payload.model_dump(exclude_unset=True)
        if "interviewer_user_id" in updates and updates["interviewer_user_id"] is not None:
            interviewer = self.repository.get_org_user(
                current_user.org_id, updates["interviewer_user_id"]
            )
            if interviewer is None:
                raise InterviewValidationError(
                    "Interviewer not found in your organization"
                )
            interview.interviewer_user_id = interviewer.id
            updates.pop("interviewer_user_id")

        for field_name, value in updates.items():
            if field_name == "title" and value is None:
                continue
            setattr(interview, field_name, value)

        schedule_changed = (
            interview.scheduled_at != previous_scheduled_at
            or interview.interviewer_user_id != previous_interviewer_id
            or interview.location_or_link != previous_location
        )
        if schedule_changed:
            candidate_label = (
                interview.candidate.full_name
                if interview.candidate is not None and interview.candidate.full_name
                else "Candidate"
            )
            emit_notifications_in_tx(
                self.repository.db,
                org_id=current_user.org_id,
                actor_user_id=current_user.id,
                recipient_user_ids=[
                    previous_interviewer_id,
                    interview.interviewer_user_id,
                    interview.created_by_user_id,
                ],
                notification_type="interview_rescheduled",
                title="Interview rescheduled",
                message=(
                    f"'{interview.title}' for {candidate_label} has updated "
                    "schedule or assignment details."
                ),
                related_entity_type="interview",
                related_entity_id=interview.id,
                action_url="/interviews",
                dedupe_key=(
                    f"interview:{interview.id}:rescheduled:"
                    f"{interview.scheduled_at.isoformat()}:{interview.interviewer_user_id}"
                ),
            )

        record_audit_log(
            self.repository.db,
            org_id=current_user.org_id,
            actor_user_id=current_user.id,
            action="interview.updated",
            entity_type="interview",
            entity_id=interview.id,
            metadata={"schedule_changed": schedule_changed},
        )
        return self.repository.save(interview)

    def cancel_interview(
        self,
        *,
        current_user: User,
        interview_id: uuid.UUID,
        reason: str | None = None,
    ) -> Interview:
        return self.update_status(
            current_user=current_user,
            interview_id=interview_id,
            payload=InterviewStatusUpdate(status="cancelled", reason=reason),
        )

    def update_status(
        self,
        *,
        current_user: User,
        interview_id: uuid.UUID,
        payload: InterviewStatusUpdate,
    ) -> Interview:
        interview = self.repository.get_by_id(
            current_user.org_id, interview_id
        )
        if interview is None:
            raise InterviewNotFoundError("Interview not found")

        if payload.status == interview.status:
            return interview

        allowed = ALLOWED_INTERVIEW_TRANSITIONS.get(
            interview.status, frozenset()
        )
        if payload.status not in allowed:
            raise InterviewValidationError(
                f"Cannot transition interview status from '{interview.status}' to '{payload.status}'"
            )

        interview.status = payload.status
        if payload.status == "cancelled" and payload.reason is not None:
            interview.cancellation_reason = payload.reason

        status_map = {
            "cancelled": ("interview_cancelled", "Interview cancelled"),
            "completed": ("interview_completed", "Interview completed"),
            "no_show": ("interview_no_show", "Interview marked no-show"),
        }
        if payload.status in status_map:
            notif_type, notif_title = status_map[payload.status]
            candidate_label = (
                interview.candidate.full_name
                if interview.candidate is not None and interview.candidate.full_name
                else "Candidate"
            )
            reason_suffix = (
                f" Reason: {payload.reason.strip()}"
                if payload.status == "cancelled" and payload.reason and payload.reason.strip()
                else ""
            )
            emit_notifications_in_tx(
                self.repository.db,
                org_id=current_user.org_id,
                actor_user_id=current_user.id,
                recipient_user_ids=[
                    interview.interviewer_user_id,
                    interview.created_by_user_id,
                ],
                notification_type=notif_type,
                title=notif_title,
                message=(
                    f"'{interview.title}' for {candidate_label} was marked "
                    f"'{payload.status.replace('_', ' ')}'.{reason_suffix}"
                ),
                related_entity_type="interview",
                related_entity_id=interview.id,
                action_url="/interviews",
                dedupe_key=f"interview:{interview.id}:status:{payload.status}",
            )

        record_audit_log(
            self.repository.db,
            org_id=current_user.org_id,
            actor_user_id=current_user.id,
            action="interview.status_updated",
            entity_type="interview",
            entity_id=interview.id,
            metadata={"status": payload.status},
        )
        return self.repository.save(interview)

    def submit_feedback(
        self,
        *,
        current_user: User,
        interview_id: uuid.UUID,
        payload: InterviewFeedbackCreate,
    ) -> InterviewFeedback:
        interview = self.repository.get_by_id(
            current_user.org_id, interview_id
        )
        if interview is None:
            raise InterviewNotFoundError("Interview not found")

        if interview.status not in FEEDBACK_ALLOWED_STATUSES:
            raise InterviewValidationError(
                f"Cannot submit feedback for an interview with status '{interview.status}'"
            )

        existing = self.repository.get_feedback_by_reviewer(
            current_user.org_id, interview.id, current_user.id
        )
        if existing is not None:
            raise InterviewFeedbackConflictError(
                "You have already submitted feedback for this interview"
            )

        feedback = InterviewFeedback(
            org_id=current_user.org_id,
            interview_id=interview.id,
            reviewer_user_id=current_user.id,
            technical_skills_rating=payload.technical_skills_rating,
            communication_rating=payload.communication_rating,
            problem_solving_rating=payload.problem_solving_rating,
            overall_rating=payload.overall_rating,
            strengths=payload.strengths,
            weaknesses=payload.weaknesses,
            comments=payload.comments,
            recommendation=payload.recommendation,
        )
        try:
            return self.repository.create_feedback(feedback)
        except IntegrityError as exc:
            self.repository.db.rollback()
            raise InterviewFeedbackConflictError(
                "You have already submitted feedback for this interview"
            ) from exc

    def list_feedback(
        self, *, current_user: User, interview_id: uuid.UUID
    ) -> list[InterviewFeedback]:
        interview = self.repository.get_by_id(
            current_user.org_id, interview_id
        )
        if interview is None:
            raise InterviewNotFoundError("Interview not found")
        return self.repository.list_feedback(current_user.org_id, interview.id)

    def get_feedback(
        self,
        *,
        current_user: User,
        interview_id: uuid.UUID,
        feedback_id: uuid.UUID,
    ) -> InterviewFeedback:
        interview = self.repository.get_by_id(
            current_user.org_id, interview_id
        )
        if interview is None:
            raise InterviewNotFoundError("Interview not found")
        feedback = self.repository.get_feedback_by_id(
            current_user.org_id, interview.id, feedback_id
        )
        if feedback is None:
            raise InterviewNotFoundError("Feedback not found")
        return feedback
