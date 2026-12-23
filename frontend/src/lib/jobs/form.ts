import type {
  EducationLevel,
  EmploymentType,
  JobCreate,
  JobRead,
  JobSkillInput,
  JobStatus,
} from "@/lib/types/api";
import {
  EDUCATION_LEVEL_OPTIONS,
  EMPLOYMENT_TYPE_OPTIONS,
  JOB_STATUS_OPTIONS,
} from "@/lib/jobs/labels";

export interface JobSkillFormValue {
  name: string;
  category: string;
  weight: string;
}

export interface JobFormValues {
  title: string;
  description: string;
  department: string;
  location: string;
  employment_type: EmploymentType | "";
  status: JobStatus;
  experience_min: string;
  experience_max: string;
  education_min_level: EducationLevel | "";
  required_certifications: string;
  required_skills: JobSkillFormValue[];
  preferred_skills: JobSkillFormValue[];
}

export interface SkillRowErrors {
  name?: string;
  category?: string;
  weight?: string;
}

export interface JobFormErrors {
  title?: string;
  description?: string;
  department?: string;
  location?: string;
  employment_type?: string;
  status?: string;
  experience_min?: string;
  experience_max?: string;
  education_min_level?: string;
  required_certifications?: string;
  required_skill_rows?: Record<number, SkillRowErrors>;
  preferred_skill_rows?: Record<number, SkillRowErrors>;
}

const MAX_CERTIFICATIONS = 50;
const MAX_CERTIFICATION_LENGTH = 150;
const MAX_SKILL_NAME_LENGTH = 100;
const MAX_SKILL_CATEGORY_LENGTH = 100;

const VALID_EMPLOYMENT_TYPES = new Set<string>(
  EMPLOYMENT_TYPE_OPTIONS.map((option) => option.value)
);
const VALID_EDUCATION_LEVELS = new Set<string>(
  EDUCATION_LEVEL_OPTIONS.map((option) => option.value)
);
const VALID_STATUSES = new Set<string>(
  JOB_STATUS_OPTIONS.map((option) => option.value)
);

export function createEmptySkill(): JobSkillFormValue {
  return { name: "", category: "", weight: "1" };
}

export function createEmptyJobFormValues(): JobFormValues {
  return {
    title: "",
    description: "",
    department: "",
    location: "",
    employment_type: "",
    status: "open",
    experience_min: "",
    experience_max: "",
    education_min_level: "",
    required_certifications: "",
    required_skills: [],
    preferred_skills: [],
  };
}

export function jobToFormValues(job: JobRead): JobFormValues {
  return {
    title: job.title,
    description: job.description,
    department: job.department ?? "",
    location: job.location ?? "",
    employment_type: job.employment_type ?? "",
    status: job.status,
    experience_min: job.experience_min == null ? "" : String(job.experience_min),
    experience_max: job.experience_max == null ? "" : String(job.experience_max),
    education_min_level: job.education_min_level ?? "",
    required_certifications: job.required_certifications.join("\n"),
    required_skills: job.required_skills.map((skill) => ({
      name: skill.name,
      category: skill.category ?? "",
      weight: String(skill.weight),
    })),
    preferred_skills: job.preferred_skills.map((skill) => ({
      name: skill.name,
      category: skill.category ?? "",
      weight: String(skill.weight),
    })),
  };
}

export function parseCertificationLines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function parseOptionalNonNegativeInteger(raw: string): {
  value: number | null;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, error: null };
  if (!/^\d+$/.test(trimmed)) {
    return {
      value: null,
      error: "Enter a whole number of years (0 or more).",
    };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    return {
      value: null,
      error: "Enter a whole number of years (0 or more).",
    };
  }
  return { value, error: null };
}

function parseSkillWeight(raw: string): {
  value: number | null;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: null, error: "Weight is required." };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { value: null, error: "Enter a whole number (1 or more)." };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 1) {
    return { value: null, error: "Weight must be 1 or more." };
  }
  return { value, error: null };
}

function validateSkillRows(
  rows: JobSkillFormValue[],
  seenSkillNames: Set<string>
): Record<number, SkillRowErrors> {
  const rowErrors: Record<number, SkillRowErrors> = {};

  rows.forEach((row, index) => {
    const errors: SkillRowErrors = {};
    const name = row.name.trim();
    const category = row.category.trim();

    if (!name) {
      errors.name = "Skill name is required.";
    } else if (name.length > MAX_SKILL_NAME_LENGTH) {
      errors.name = `Skill name must be ${MAX_SKILL_NAME_LENGTH} characters or fewer.`;
    } else {
      const key = name.toLowerCase();
      if (seenSkillNames.has(key)) {
        errors.name = `Duplicate skill name: ${name}.`;
      } else {
        seenSkillNames.add(key);
      }
    }

    if (category.length > MAX_SKILL_CATEGORY_LENGTH) {
      errors.category = `Category must be ${MAX_SKILL_CATEGORY_LENGTH} characters or fewer.`;
    }

    const weight = parseSkillWeight(row.weight);
    if (weight.error) {
      errors.weight = weight.error;
    }

    if (Object.keys(errors).length > 0) {
      rowErrors[index] = errors;
    }
  });

  return rowErrors;
}

export function validateJobForm(values: JobFormValues): JobFormErrors {
  const errors: JobFormErrors = {};

  const title = values.title.trim();
  if (!title) {
    errors.title = "Job title is required.";
  } else if (title.length > 200) {
    errors.title = "Job title must be 200 characters or fewer.";
  }

  const description = values.description.trim();
  if (!description) {
    errors.description = "Job description is required.";
  }

  const department = values.department.trim();
  if (department.length > 100) {
    errors.department = "Department must be 100 characters or fewer.";
  }

  const location = values.location.trim();
  if (location.length > 150) {
    errors.location = "Location must be 150 characters or fewer.";
  }

  if (
    values.employment_type !== "" &&
    !VALID_EMPLOYMENT_TYPES.has(values.employment_type)
  ) {
    errors.employment_type = "Select a supported employment type.";
  }

  if (!VALID_STATUSES.has(values.status)) {
    errors.status = "Select a valid job status.";
  }

  const minExperience = parseOptionalNonNegativeInteger(values.experience_min);
  if (minExperience.error) errors.experience_min = minExperience.error;
  const maxExperience = parseOptionalNonNegativeInteger(values.experience_max);
  if (maxExperience.error) errors.experience_max = maxExperience.error;
  if (
    minExperience.value != null &&
    maxExperience.value != null &&
    maxExperience.value < minExperience.value
  ) {
    errors.experience_max =
      "Maximum experience must be greater than or equal to minimum experience.";
  }

  if (
    values.education_min_level !== "" &&
    !VALID_EDUCATION_LEVELS.has(values.education_min_level)
  ) {
    errors.education_min_level = "Select a supported education level.";
  }

  const certifications = parseCertificationLines(
    values.required_certifications
  );
  if (certifications.length > MAX_CERTIFICATIONS) {
    errors.required_certifications = `No more than ${MAX_CERTIFICATIONS} certifications can be added.`;
  } else {
    const seenCertifications = new Set<string>();
    for (const certification of certifications) {
      if (certification.length > MAX_CERTIFICATION_LENGTH) {
        errors.required_certifications = `Certification names must be ${MAX_CERTIFICATION_LENGTH} characters or fewer.`;
        break;
      }
      const key = certification.replace(/\s+/g, " ").toLowerCase();
      if (seenCertifications.has(key)) {
        errors.required_certifications = `Duplicate certification name: ${certification}.`;
        break;
      }
      seenCertifications.add(key);
    }
  }

  const seenSkillNames = new Set<string>();
  const requiredRowErrors = validateSkillRows(
    values.required_skills,
    seenSkillNames
  );
  if (Object.keys(requiredRowErrors).length > 0) {
    errors.required_skill_rows = requiredRowErrors;
  }

  const preferredRowErrors = validateSkillRows(
    values.preferred_skills,
    seenSkillNames
  );
  if (Object.keys(preferredRowErrors).length > 0) {
    errors.preferred_skill_rows = preferredRowErrors;
  }

  return errors;
}

export function hasJobFormErrors(errors: JobFormErrors): boolean {
  return Boolean(
    errors.title ||
      errors.description ||
      errors.department ||
      errors.location ||
      errors.employment_type ||
      errors.status ||
      errors.experience_min ||
      errors.experience_max ||
      errors.education_min_level ||
      errors.required_certifications ||
      (errors.required_skill_rows &&
        Object.keys(errors.required_skill_rows).length > 0) ||
      (errors.preferred_skill_rows &&
        Object.keys(errors.preferred_skill_rows).length > 0)
  );
}

export function isJobFormDirty(
  values: JobFormValues,
  baseline: JobFormValues
): boolean {
  return JSON.stringify(values) !== JSON.stringify(baseline);
}

export function buildJobPayload(values: JobFormValues): JobCreate {
  const minExperience = parseOptionalNonNegativeInteger(
    values.experience_min
  ).value;
  const maxExperience = parseOptionalNonNegativeInteger(
    values.experience_max
  ).value;

  const mapSkills = (rows: JobSkillFormValue[]): JobSkillInput[] =>
    rows.map((skill) => ({
      name: skill.name.trim(),
      category: skill.category.trim() || null,
      weight: Number(skill.weight.trim()),
    }));

  return {
    title: values.title.trim(),
    description: values.description.trim(),
    department: values.department.trim() || null,
    location: values.location.trim() || null,
    employment_type: values.employment_type || null,
    status: values.status,
    experience_min: minExperience,
    experience_max: maxExperience,
    education_min_level: values.education_min_level || null,
    required_certifications: parseCertificationLines(
      values.required_certifications
    ),
    required_skills: mapSkills(values.required_skills),
    preferred_skills: mapSkills(values.preferred_skills),
  };
}
