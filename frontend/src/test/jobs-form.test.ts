import { describe, expect, it } from "vitest";
import {
  buildJobPayload,
  createEmptyJobFormValues,
  hasJobFormErrors,
  isJobFormDirty,
  jobToFormValues,
  parseCertificationLines,
  validateJobForm,
  type JobFormValues,
} from "@/lib/jobs/form";
import { makeJob } from "@/test/jobs-fixtures";

function validValues(
  overrides: Partial<JobFormValues> = {}
): JobFormValues {
  return {
    ...createEmptyJobFormValues(),
    title: "  Senior Backend Engineer  ",
    description: "  Build reliable APIs.  ",
    department: "  Engineering ",
    location: " Remote ",
    employment_type: "full_time",
    experience_min: "5",
    experience_max: "8",
    education_min_level: "bachelor",
    required_certifications: "AWS Certified Developer\n\nCKA\n",
    required_skills: [
      { name: " Python ", category: " Backend ", weight: "3" },
      { name: "PostgreSQL", category: "", weight: "2" },
    ],
    preferred_skills: [{ name: "FastAPI", category: "Backend", weight: "1" }],
    ...overrides,
  };
}

describe("jobs form validation and payload mapping", () => {
  it("requires title and description and validates lengths and enums", () => {
    const errors = validateJobForm(
      validValues({
        title: "   ",
        description: "",
        department: "d".repeat(101),
        location: "l".repeat(151),
        employment_type: "invalid" as JobFormValues["employment_type"],
        education_min_level: "phd" as JobFormValues["education_min_level"],
        status: "paused" as JobFormValues["status"],
      })
    );
    expect(errors.title).toBe("Job title is required.");
    expect(errors.description).toBe("Job description is required.");
    expect(errors.department).toContain("100 characters");
    expect(errors.location).toContain("150 characters");
    expect(errors.employment_type).toContain("supported employment type");
    expect(errors.education_min_level).toContain("supported education level");
    expect(errors.status).toContain("valid job status");
    expect(hasJobFormErrors(errors)).toBe(true);
    expect(
      validateJobForm(validValues({ title: "t".repeat(201) })).title
    ).toContain("200 characters");
  });

  it("validates experience as whole non-negative numbers with max >= min", () => {
    expect(
      validateJobForm(validValues({ experience_min: "-1" })).experience_min
    ).toContain("whole number");
    expect(
      validateJobForm(validValues({ experience_min: "2.5" })).experience_min
    ).toContain("whole number");
    expect(
      validateJobForm(validValues({ experience_min: "8", experience_max: "5" }))
        .experience_max
    ).toContain("greater than or equal");
    expect(
      validateJobForm(validValues({ experience_min: "0", experience_max: "0" }))
    ).toEqual({});
    expect(
      validateJobForm(validValues({ experience_min: "", experience_max: "" }))
    ).toEqual({});
  });

  it("validates certification count, length, and normalized duplicates", () => {
    const lines = Array.from({ length: 51 }, (_, index) => `Cert ${index}`);
    expect(
      validateJobForm(
        validValues({ required_certifications: lines.join("\n") })
      ).required_certifications
    ).toContain("No more than 50");
    expect(
      validateJobForm(
        validValues({ required_certifications: "c".repeat(151) })
      ).required_certifications
    ).toContain("150 characters");
    expect(
      validateJobForm(
        validValues({
          required_certifications: "AWS  Certified\n aws certified ",
        })
      ).required_certifications
    ).toContain("Duplicate certification name");
    expect(
      parseCertificationLines(" One \n\n Two ")
    ).toEqual(["One", "Two"]);
  });

  it("validates skill rows and cross-list duplicate names", () => {
    const errors = validateJobForm(
      validValues({
        required_skills: [
          { name: "", category: "x".repeat(101), weight: "0" },
          { name: "Python", category: "", weight: "1.5" },
          { name: "n".repeat(101), category: "", weight: "" },
        ],
        preferred_skills: [{ name: " python ", category: "", weight: "2" }],
      })
    );
    expect(errors.required_skill_rows?.[0].name).toContain("required");
    expect(errors.required_skill_rows?.[0].category).toContain("100 characters");
    expect(errors.required_skill_rows?.[0].weight).toContain("1 or more");
    expect(errors.required_skill_rows?.[1].weight).toContain("whole number");
    expect(errors.required_skill_rows?.[2].name).toContain("100 characters");
    expect(errors.required_skill_rows?.[2].weight).toContain("required");
    expect(errors.preferred_skill_rows?.[0].name).toContain("Duplicate skill name");
  });

  it("builds a trimmed JobCreate payload with nulls for empty optional fields", () => {
    const payload = buildJobPayload(validValues());
    expect(payload).toEqual({
      title: "Senior Backend Engineer",
      description: "Build reliable APIs.",
      department: "Engineering",
      location: "Remote",
      employment_type: "full_time",
      status: "open",
      experience_min: 5,
      experience_max: 8,
      education_min_level: "bachelor",
      required_certifications: ["AWS Certified Developer", "CKA"],
      required_skills: [
        { name: "Python", category: "Backend", weight: 3 },
        { name: "PostgreSQL", category: null, weight: 2 },
      ],
      preferred_skills: [
        { name: "FastAPI", category: "Backend", weight: 1 },
      ],
    });

    const minimal = buildJobPayload(
      validValues({
        department: " ",
        location: "",
        employment_type: "",
        education_min_level: "",
        experience_min: "",
        experience_max: "",
        required_certifications: "",
        required_skills: [],
        preferred_skills: [],
      })
    );
    expect(minimal.department).toBeNull();
    expect(minimal.location).toBeNull();
    expect(minimal.employment_type).toBeNull();
    expect(minimal.education_min_level).toBeNull();
    expect(minimal.experience_min).toBeNull();
    expect(minimal.experience_max).toBeNull();
    expect(minimal.required_certifications).toEqual([]);
    expect(minimal.required_skills).toEqual([]);
    expect(minimal.preferred_skills).toEqual([]);
  });

  it("maps existing jobs to form values without dropping zero values and detects dirty state", () => {
    const job = makeJob({
      experience_min: 0,
      experience_max: null,
      department: null,
      preferred_skills: [],
    });
    const values = jobToFormValues(job);
    expect(values.experience_min).toBe("0");
    expect(values.experience_max).toBe("");
    expect(values.department).toBe("");
    expect(values.required_certifications).toBe("AWS Certified Developer");
    expect(values.required_skills[0]).toEqual({
      name: "Python",
      category: "Backend",
      weight: "3",
    });
    expect(isJobFormDirty(values, jobToFormValues(job))).toBe(false);
    expect(
      isJobFormDirty({ ...values, title: `${values.title} II` }, values)
    ).toBe(true);
  });
});
