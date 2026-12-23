import { describe, expect, it } from "vitest";
import {
  formatRelativeTime,
  formatRoleLabel,
  getDisplayNameFromEmail,
  getInitials,
  safeRedirectPath,
} from "@/lib/utils";

describe("utils", () => {
  describe("safeRedirectPath", () => {
    it("allows valid internal paths", () => {
      expect(safeRedirectPath("/jobs")).toBe("/jobs");
      expect(safeRedirectPath("/candidates?page=2")).toBe("/candidates?page=2");
    });

    it("falls back for unsafe or auth-loop targets", () => {
      expect(safeRedirectPath(null)).toBe("/dashboard");
      expect(safeRedirectPath("https://evil.example.com")).toBe("/dashboard");
      expect(safeRedirectPath("//evil.example.com")).toBe("/dashboard");
      expect(safeRedirectPath("/\\evil")).toBe("/dashboard");
      expect(safeRedirectPath("/login")).toBe("/dashboard");
      expect(safeRedirectPath("/login?next=/dashboard")).toBe("/dashboard");
      expect(safeRedirectPath("/register")).toBe("/dashboard");
    });
  });

  describe("formatRelativeTime", () => {
    const now = new Date("2026-12-23T12:00:00Z");

    it("formats recent timestamps relatively", () => {
      expect(formatRelativeTime(null, now)).toBe("—");
      expect(formatRelativeTime("not-a-date", now)).toBe("—");
      expect(formatRelativeTime("2026-12-23T11:59:40Z", now)).toBe("just now");
      expect(formatRelativeTime("2026-12-23T11:50:00Z", now)).toBe("10m ago");
      expect(formatRelativeTime("2026-12-23T09:00:00Z", now)).toBe("3h ago");
      expect(formatRelativeTime("2026-12-20T12:00:00Z", now)).toBe("3d ago");
      expect(formatRelativeTime("2026-12-09T12:00:00Z", now)).toBe("2w ago");
    });

    it("falls back to an absolute date for old or future values", () => {
      expect(formatRelativeTime("2026-10-01T12:00:00Z", now)).toContain("Oct");
      expect(formatRelativeTime("2026-12-25T12:00:00Z", now)).toContain("Dec");
      expect(formatRelativeTime("2026-12-23T12:00:30Z", now)).toBe("just now");
    });
  });

  describe("getInitials", () => {
    it("derives initials from emails and names", () => {
      expect(getInitials("alice.smith@example.com")).toBe("AS");
      expect(getInitials("Bob Example")).toBe("BE");
      expect(getInitials("admin@acme.example.com")).toBe("AD");
      expect(getInitials(null)).toBe("HL");
    });
  });

  describe("getDisplayNameFromEmail", () => {
    it("formats email local-part into readable name", () => {
      expect(getDisplayNameFromEmail("jane.doe@acme.example.com")).toBe(
        "Jane Doe"
      );
      expect(getDisplayNameFromEmail("hr_lead@acme.example.com")).toBe(
        "Hr Lead"
      );
    });
  });

  describe("formatRoleLabel", () => {
    it("maps backend role literals to labels", () => {
      expect(formatRoleLabel("admin")).toBe("Admin");
      expect(formatRoleLabel("recruiter")).toBe("Recruiter");
    });
  });
});
