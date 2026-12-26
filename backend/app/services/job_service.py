from __future__ import annotations

import uuid

from sqlalchemy import func

from app.models import Job, JobRequirement, User
from app.repositories.job_repository import JobRepository
from app.schemas.job import JobCreate, JobSkillInput, JobStatus, JobUpdate
from app.services.audit_service import record_audit_log
from app.services.notification_service import (
    emit_notifications_in_tx,
    get_org_admin_ids,
)

SkillPlan = list[tuple[str, str | None, int]]


class JobNotFoundError(Exception):
    pass


class JobValidationError(Exception):
    pass


class JobService:
    def __init__(self, repository: JobRepository) -> None:
        self._repository = repository

    def create_job(self, *, current_user: User, payload: JobCreate) -> Job:
        job = Job(
            org_id=current_user.org_id,
            created_by_user_id=current_user.id,
            title=payload.title,
            description=payload.description,
            department=payload.department,
            location=payload.location,
            employment_type=payload.employment_type,
            experience_min=payload.experience_min,
            experience_max=payload.experience_max,
            education_min_level=payload.education_min_level,
            required_certifications=list(payload.required_certifications),
            status=payload.status,
        )
        self._append_requirements(job, "must_have", payload.required_skills)
        self._append_requirements(job, "nice_to_have", payload.preferred_skills)
        self._repository.add(job)
        self._repository.flush()
        admin_ids = get_org_admin_ids(
            self._repository.session,
            current_user.org_id,
            exclude_user_id=current_user.id,
        )
        emit_notifications_in_tx(
            self._repository.session,
            org_id=current_user.org_id,
            actor_user_id=current_user.id,
            recipient_user_ids=admin_ids,
            notification_type="job_created",
            title="New job created",
            message=f"Job requisition '{job.title}' was created with status '{job.status}'.",
            related_entity_type="job",
            related_entity_id=job.id,
            action_url=f"/jobs/{job.id}",
            dedupe_key=f"job:{job.id}:created",
        )
        record_audit_log(
            self._repository.session,
            org_id=current_user.org_id,
            actor_user_id=current_user.id,
            action="job.created",
            entity_type="job",
            entity_id=job.id,
            metadata={"status": job.status},
        )
        self._commit()
        return self._get_active_or_raise(job.id, current_user.org_id)

    def list_jobs(
        self,
        *,
        current_user: User,
        page: int,
        page_size: int,
        search: str | None,
        status: JobStatus | None,
        department: str | None,
        sort_by: str,
        sort_order: str,
    ) -> tuple[list[Job], int]:
        cleaned_search = search.strip() if search else None
        cleaned_department = department.strip() if department else None
        return self._repository.list_for_org(
            org_id=current_user.org_id,
            page=page,
            page_size=page_size,
            search=cleaned_search or None,
            status=status,
            department=cleaned_department or None,
            sort_by=sort_by,
            sort_order=sort_order,
        )

    def get_job(self, *, current_user: User, job_id: uuid.UUID) -> Job:
        return self._get_active_or_raise(job_id, current_user.org_id)

    def update_job(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        payload: JobUpdate,
    ) -> Job:
        job = self._get_active_or_raise(job_id, current_user.org_id)
        previous_status = job.status
        fields = payload.model_fields_set

        new_experience_min = (
            payload.experience_min
            if "experience_min" in fields
            else job.experience_min
        )
        new_experience_max = (
            payload.experience_max
            if "experience_max" in fields
            else job.experience_max
        )
        if (
            new_experience_min is not None
            and new_experience_max is not None
            and new_experience_max < new_experience_min
        ):
            raise JobValidationError(
                "experience_max must be greater than or equal to experience_min"
            )

        skill_plan: tuple[SkillPlan, SkillPlan] | None = None
        if "required_skills" in fields or "preferred_skills" in fields:
            skill_plan = self._build_skill_plan(
                job=job,
                payload=payload,
                replace_required="required_skills" in fields,
                replace_preferred="preferred_skills" in fields,
            )

        for field in (
            "title",
            "description",
            "department",
            "location",
            "employment_type",
            "experience_min",
            "experience_max",
            "education_min_level",
            "status",
        ):
            if field in fields:
                setattr(job, field, getattr(payload, field))
        if "required_certifications" in fields:
            job.required_certifications = list(
                payload.required_certifications or []
            )

        if skill_plan is not None:
            required_plan, preferred_plan = skill_plan
            self._replace_requirements(job, required_plan, preferred_plan)

        job.updated_at = func.now()
        if job.status != previous_status:
            action_word = "closed" if job.status == "closed" else "reopened"
            recipients = [
                job.created_by_user_id,
                *get_org_admin_ids(
                    self._repository.session,
                    current_user.org_id,
                    exclude_user_id=current_user.id,
                ),
            ]
            emit_notifications_in_tx(
                self._repository.session,
                org_id=current_user.org_id,
                actor_user_id=current_user.id,
                recipient_user_ids=recipients,
                notification_type="job_status_changed",
                title=f"Job {action_word}",
                message=(
                    f"Job '{job.title}' status changed from '{previous_status}' "
                    f"to '{job.status}'."
                ),
                related_entity_type="job",
                related_entity_id=job.id,
                action_url=f"/jobs/{job.id}",
                dedupe_key=None,
            )
        record_audit_log(
            self._repository.session,
            org_id=current_user.org_id,
            actor_user_id=current_user.id,
            action="job.updated",
            entity_type="job",
            entity_id=job.id,
            metadata={"fields": sorted(fields), "status": job.status},
        )
        self._commit()
        return self._get_active_or_raise(job_id, current_user.org_id)

    def archive_job(self, *, current_user: User, job_id: uuid.UUID) -> None:
        job = self._get_active_or_raise(job_id, current_user.org_id)
        now = func.now()
        job.archived_at = now
        job.updated_at = now
        recipients = [
            job.created_by_user_id,
            *get_org_admin_ids(
                self._repository.session,
                current_user.org_id,
                exclude_user_id=current_user.id,
            ),
        ]
        emit_notifications_in_tx(
            self._repository.session,
            org_id=current_user.org_id,
            actor_user_id=current_user.id,
            recipient_user_ids=recipients,
            notification_type="job_archived",
            title="Job archived",
            message=f"Job requisition '{job.title}' was archived.",
            related_entity_type="job",
            related_entity_id=job.id,
            action_url="/jobs?status=open",
            dedupe_key=f"job:{job.id}:archived",
        )
        record_audit_log(
            self._repository.session,
            org_id=current_user.org_id,
            actor_user_id=current_user.id,
            action="job.archived",
            entity_type="job",
            entity_id=job.id,
        )
        self._commit()

    def _get_active_or_raise(self, job_id: uuid.UUID, org_id: uuid.UUID) -> Job:
        job = self._repository.get_active_by_id(job_id, org_id)
        if job is None:
            raise JobNotFoundError("Job not found")
        return job

    def _append_requirements(
        self,
        job: Job,
        requirement_type: str,
        skills: list[JobSkillInput],
    ) -> None:
        for skill in skills:
            job.requirements.append(
                JobRequirement(
                    org_id=job.org_id,
                    skill=skill.name,
                    category=skill.category,
                    requirement_type=requirement_type,
                    weight=skill.weight,
                )
            )

    def _build_skill_plan(
        self,
        *,
        job: Job,
        payload: JobUpdate,
        replace_required: bool,
        replace_preferred: bool,
    ) -> tuple[SkillPlan, SkillPlan]:
        if replace_required:
            required = [
                (skill.name, skill.category, skill.weight)
                for skill in (payload.required_skills or [])
            ]
        else:
            required = [
                (requirement.skill, requirement.category, requirement.weight)
                for requirement in job.requirements
                if requirement.requirement_type == "must_have"
            ]

        if replace_preferred:
            preferred = [
                (skill.name, skill.category, skill.weight)
                for skill in (payload.preferred_skills or [])
            ]
        else:
            preferred = [
                (requirement.skill, requirement.category, requirement.weight)
                for requirement in job.requirements
                if requirement.requirement_type == "nice_to_have"
            ]

        seen: set[str] = set()
        for name, _, _ in [*required, *preferred]:
            key = name.casefold()
            if key in seen:
                raise JobValidationError(f"Duplicate skill name: {name}")
            seen.add(key)

        return required, preferred

    def _replace_requirements(
        self,
        job: Job,
        required_plan: SkillPlan,
        preferred_plan: SkillPlan,
    ) -> None:
        job.requirements.clear()
        self._repository.flush()
        for name, category, weight in required_plan:
            job.requirements.append(
                JobRequirement(
                    org_id=job.org_id,
                    skill=name,
                    category=category,
                    requirement_type="must_have",
                    weight=weight,
                )
            )
        for name, category, weight in preferred_plan:
            job.requirements.append(
                JobRequirement(
                    org_id=job.org_id,
                    skill=name,
                    category=category,
                    requirement_type="nice_to_have",
                    weight=weight,
                )
            )

    def _commit(self) -> None:
        try:
            self._repository.commit()
        except Exception:
            self._repository.rollback()
            raise
