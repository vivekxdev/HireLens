from __future__ import annotations

import uuid

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError

from app.models import (
    Candidate,
    CandidateApplication,
    CandidateApplicationHistory,
    Job,
    User,
)
from app.repositories.candidate_application_repository import (
    CandidateApplicationRepository,
)
from app.repositories.candidate_repository import CandidateRepository
from app.repositories.job_repository import JobRepository
from app.schemas.recruiter_workflow import (
    ApplicationStatus,
    CandidateStatusUpdate,
    DecisionCreate,
)
from app.services.candidate_service import CandidateNotFoundError
from app.services.job_service import JobNotFoundError
from app.services.notification_service import (
    emit_notifications_in_tx,
    get_candidate_job_interviewer_ids,
    get_org_admin_ids,
)

ALLOWED_TRANSITIONS: dict[str, frozenset[str]] = {
    "new": frozenset({"shortlisted", "rejected", "withdrawn"}),
    "shortlisted": frozenset({"interview", "rejected", "withdrawn", "new"}),
    "interview": frozenset({"selected", "rejected", "withdrawn"}),
    "selected": frozenset({"hired", "rejected", "withdrawn"}),
    "hired": frozenset(),
    "rejected": frozenset(),
    "withdrawn": frozenset(),
}

DECISION_TARGET_STATUS: dict[str, str] = {
    "move_to_interview": "interview",
    "select": "selected",
    "reject": "rejected",
    "hire": "hired",
    "withdraw": "withdrawn",
}


class WorkflowValidationError(Exception):
    pass


class RecruiterWorkflowService:
    def __init__(
        self,
        repository: CandidateApplicationRepository,
        *,
        job_repository: JobRepository | None = None,
        candidate_repository: CandidateRepository | None = None,
    ) -> None:
        self._repository = repository
        self._jobs = job_repository or JobRepository(repository.session)
        self._candidates = candidate_repository or CandidateRepository(
            repository.session
        )

    def _workflow_recipients(
        self,
        *,
        org_id: uuid.UUID,
        job: Job,
        candidate_id: uuid.UUID,
        actor_user_id: uuid.UUID,
        include_admins: bool = False,
    ) -> list[uuid.UUID | None]:
        interviewers = get_candidate_job_interviewer_ids(
            self._repository.session,
            org_id=org_id,
            job_id=job.id,
            candidate_id=candidate_id,
            exclude_user_id=actor_user_id,
        )
        recipients: list[uuid.UUID | None] = [
            job.created_by_user_id,
            *interviewers,
        ]
        if include_admins:
            recipients.extend(
                get_org_admin_ids(
                    self._repository.session,
                    org_id,
                    exclude_user_id=actor_user_id,
                )
            )
        return recipients

    def add_to_shortlist(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
    ) -> tuple[CandidateApplication, bool]:
        org_id, job, candidate = self._validate_context(
            current_user=current_user,
            job_id=job_id,
            candidate_id=candidate_id,
        )
        for attempt in range(2):
            application = self._repository.get_for_update(
                org_id=org_id,
                job_id=job_id,
                candidate_id=candidate_id,
            )
            if application is not None:
                if application.status == "shortlisted":
                    return application, False
                self._require_transition(application.status, "shortlisted")
                previous_status = application.status
                application.status = "shortlisted"
                application.updated_at = func.now()
            else:
                previous_status = "new"
                application = CandidateApplication(
                    org_id=org_id,
                    job_id=job_id,
                    candidate_id=candidate_id,
                    status="shortlisted",
                )
                self._repository.add(application)

            history = self._make_history(
                org_id=org_id,
                job_id=job_id,
                candidate_id=candidate_id,
                previous_status=previous_status,
                new_status="shortlisted",
                action="shortlist_added",
                reason=None,
                recruiter_user_id=current_user.id,
            )
            self._repository.add(history)
            try:
                self._repository.session.flush()
                candidate_label = candidate.full_name or "Candidate"
                emit_notifications_in_tx(
                    self._repository.session,
                    org_id=org_id,
                    actor_user_id=current_user.id,
                    recipient_user_ids=self._workflow_recipients(
                        org_id=org_id,
                        job=job,
                        candidate_id=candidate_id,
                        actor_user_id=current_user.id,
                    ),
                    notification_type="candidate_shortlisted",
                    title="Candidate shortlisted",
                    message=(
                        f"{candidate_label} was shortlisted for '{job.title}'."
                    ),
                    related_entity_type="candidate",
                    related_entity_id=candidate_id,
                    action_url=f"/candidates/{candidate_id}",
                    dedupe_key=f"workflow:{history.id}",
                )
                self._repository.commit()
            except IntegrityError:
                self._repository.rollback()
                if attempt == 0:
                    continue
                raise
            except Exception:
                self._repository.rollback()
                raise
            self._repository.refresh(application)
            return application, True
        raise RuntimeError("Shortlist update retry limit exceeded")

    def remove_from_shortlist(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
    ) -> None:
        org_id, job, candidate = self._validate_context(
            current_user=current_user,
            job_id=job_id,
            candidate_id=candidate_id,
        )
        application = self._repository.get_for_update(
            org_id=org_id,
            job_id=job_id,
            candidate_id=candidate_id,
        )
        if application is None or application.status == "new":
            return
        self._require_transition(application.status, "new")
        previous_status = application.status
        application.status = "new"
        application.updated_at = func.now()
        history = self._make_history(
            org_id=org_id,
            job_id=job_id,
            candidate_id=candidate_id,
            previous_status=previous_status,
            new_status="new",
            action="shortlist_removed",
            reason=None,
            recruiter_user_id=current_user.id,
        )
        self._repository.add(history)
        try:
            self._repository.session.flush()
            candidate_label = candidate.full_name or "Candidate"
            emit_notifications_in_tx(
                self._repository.session,
                org_id=org_id,
                actor_user_id=current_user.id,
                recipient_user_ids=self._workflow_recipients(
                    org_id=org_id,
                    job=job,
                    candidate_id=candidate_id,
                    actor_user_id=current_user.id,
                ),
                notification_type="candidate_removed_from_shortlist",
                title="Candidate removed from shortlist",
                message=(
                    f"{candidate_label} was removed from the shortlist for '{job.title}'."
                ),
                related_entity_type="candidate",
                related_entity_id=candidate_id,
                action_url=f"/candidates/{candidate_id}",
                dedupe_key=f"workflow:{history.id}",
            )
            self._repository.commit()
        except Exception:
            self._repository.rollback()
            raise
        self._repository.refresh(application)

    def list_shortlist(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        page: int,
        page_size: int,
    ) -> tuple[list[CandidateApplication], int]:
        org_id = current_user.org_id
        if self._jobs.get_active_by_id(job_id, org_id) is None:
            raise JobNotFoundError("Job not found")
        return self._repository.list_shortlisted_for_job(
            org_id=org_id,
            job_id=job_id,
            page=page,
            page_size=page_size,
        )

    def update_status(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
        payload: CandidateStatusUpdate,
    ) -> CandidateApplication | None:
        org_id, job, candidate = self._validate_context(
            current_user=current_user,
            job_id=job_id,
            candidate_id=candidate_id,
        )
        target_status = payload.status
        for attempt in range(2):
            application = self._repository.get_for_update(
                org_id=org_id,
                job_id=job_id,
                candidate_id=candidate_id,
            )
            current_status = application.status if application is not None else "new"
            if current_status == target_status:
                if application is not None:
                    return application
                return None
            self._require_transition(current_status, target_status)
            if application is None:
                application = CandidateApplication(
                    org_id=org_id,
                    job_id=job_id,
                    candidate_id=candidate_id,
                    status=target_status,
                )
                self._repository.add(application)
            else:
                application.status = target_status
                application.updated_at = func.now()
            history = self._make_history(
                org_id=org_id,
                job_id=job_id,
                candidate_id=candidate_id,
                previous_status=current_status,
                new_status=target_status,
                action="status_updated",
                reason=payload.reason,
                recruiter_user_id=current_user.id,
            )
            self._repository.add(history)
            try:
                self._repository.session.flush()
                candidate_label = candidate.full_name or "Candidate"
                emit_notifications_in_tx(
                    self._repository.session,
                    org_id=org_id,
                    actor_user_id=current_user.id,
                    recipient_user_ids=self._workflow_recipients(
                        org_id=org_id,
                        job=job,
                        candidate_id=candidate_id,
                        actor_user_id=current_user.id,
                        include_admins=target_status in {"selected", "hired"},
                    ),
                    notification_type="candidate_status_changed",
                    title="Candidate status updated",
                    message=(
                        f"{candidate_label} moved from '{current_status}' to "
                        f"'{target_status}' for '{job.title}'."
                    ),
                    related_entity_type="candidate",
                    related_entity_id=candidate_id,
                    action_url=f"/candidates/{candidate_id}",
                    dedupe_key=f"workflow:{history.id}",
                )
                self._repository.commit()
            except IntegrityError:
                self._repository.rollback()
                if attempt == 0:
                    continue
                raise
            except Exception:
                self._repository.rollback()
                raise
            self._repository.refresh(application)
            return application
        raise RuntimeError("Status update retry limit exceeded")

    def record_decision(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
        payload: DecisionCreate,
    ) -> tuple[CandidateApplication, CandidateApplicationHistory | None]:
        org_id, job, candidate = self._validate_context(
            current_user=current_user,
            job_id=job_id,
            candidate_id=candidate_id,
        )
        target_status = DECISION_TARGET_STATUS.get(payload.decision)
        if target_status is None:
            raise WorkflowValidationError("Invalid hiring decision")
        for attempt in range(2):
            application = self._repository.get_for_update(
                org_id=org_id,
                job_id=job_id,
                candidate_id=candidate_id,
            )
            current_status = application.status if application is not None else "new"
            if current_status == target_status:
                if application is None:
                    raise RuntimeError("Application missing for current status")
                return application, None
            self._require_transition(current_status, target_status)
            if application is None:
                application = CandidateApplication(
                    org_id=org_id,
                    job_id=job_id,
                    candidate_id=candidate_id,
                    status=target_status,
                )
                self._repository.add(application)
            else:
                application.status = target_status
                application.updated_at = func.now()
            history = self._make_history(
                org_id=org_id,
                job_id=job_id,
                candidate_id=candidate_id,
                previous_status=current_status,
                new_status=target_status,
                action=payload.decision,
                reason=payload.reason,
                recruiter_user_id=current_user.id,
            )
            self._repository.add(history)
            try:
                self._repository.session.flush()
                candidate_label = candidate.full_name or "Candidate"
                decision_label = payload.decision.replace("_", " ")
                emit_notifications_in_tx(
                    self._repository.session,
                    org_id=org_id,
                    actor_user_id=current_user.id,
                    recipient_user_ids=self._workflow_recipients(
                        org_id=org_id,
                        job=job,
                        candidate_id=candidate_id,
                        actor_user_id=current_user.id,
                        include_admins=target_status in {"selected", "hired"},
                    ),
                    notification_type="hiring_decision_recorded",
                    title=f"Hiring decision: {decision_label}",
                    message=(
                        f"{candidate_label} was marked '{target_status}' "
                        f"({decision_label}) for '{job.title}'."
                    ),
                    related_entity_type="candidate",
                    related_entity_id=candidate_id,
                    action_url=f"/candidates/{candidate_id}",
                    dedupe_key=f"workflow:{history.id}",
                )
                self._repository.commit()
            except IntegrityError:
                self._repository.rollback()
                if attempt == 0:
                    continue
                raise
            except Exception:
                self._repository.rollback()
                raise
            self._repository.refresh(application)
            self._repository.refresh(history)
            return application, history
        raise RuntimeError("Decision update retry limit exceeded")

    def list_history(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
    ) -> list[CandidateApplicationHistory]:
        org_id, _, _ = self._validate_context(
            current_user=current_user,
            job_id=job_id,
            candidate_id=candidate_id,
        )
        return self._repository.list_history(
            org_id=org_id,
            job_id=job_id,
            candidate_id=candidate_id,
        )

    def _validate_context(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
    ) -> tuple[uuid.UUID, Job, Candidate]:
        org_id = current_user.org_id
        job = self._jobs.get_active_by_id(job_id, org_id)
        if job is None:
            raise JobNotFoundError("Job not found")
        candidate = self._candidates.get_for_org(candidate_id, org_id)
        if candidate is None:
            raise CandidateNotFoundError("Candidate not found")
        if not self._repository.is_candidate_associated_with_job(
            org_id=org_id,
            job_id=job_id,
            candidate_id=candidate_id,
        ):
            raise CandidateNotFoundError("Candidate not associated with job")
        return org_id, job, candidate

    @staticmethod
    def _require_transition(previous_status: str, new_status: str) -> None:
        allowed = ALLOWED_TRANSITIONS.get(previous_status, frozenset())
        if new_status not in allowed:
            raise WorkflowValidationError(
                f"Cannot transition candidate status from '{previous_status}' "
                f"to '{new_status}'"
            )

    @staticmethod
    def _make_history(
        *,
        org_id: uuid.UUID,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
        previous_status: ApplicationStatus,
        new_status: ApplicationStatus,
        action: str,
        reason: str | None,
        recruiter_user_id: uuid.UUID,
    ) -> CandidateApplicationHistory:
        return CandidateApplicationHistory(
            org_id=org_id,
            job_id=job_id,
            candidate_id=candidate_id,
            previous_status=previous_status,
            new_status=new_status,
            action=action,
            reason=reason,
            recruiter_user_id=recruiter_user_id,
        )
