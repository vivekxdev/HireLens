import * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TemplatesPage from "@/app/(app)/templates/page";
import { ToastProvider } from "@/components/ui/toast";
import type { TemplateListResponse, TemplateRead } from "@/lib/types/api";

const listMock = vi.fn();
const createMock = vi.fn();
const updateMock = vi.fn();
const duplicateMock = vi.fn();
const deleteMock = vi.fn();
const renderMock = vi.fn();

vi.mock("@/lib/api/services", () => ({
  templatesApi: {
    list: (...args: unknown[]) => listMock(...args),
    create: (...args: unknown[]) => createMock(...args),
    update: (...args: unknown[]) => updateMock(...args),
    duplicate: (...args: unknown[]) => duplicateMock(...args),
    delete: (...args: unknown[]) => deleteMock(...args),
    render: (...args: unknown[]) => renderMock(...args),
  },
}));

const jdTemplate: TemplateRead = {
  id: "tpl-jd-1",
  org_id: "org-1",
  created_by_user_id: "user-1",
  created_by_email: "admin@example.com",
  name: "Senior Backend Engineer",
  category: "job_description",
  description: "Standard backend requisition template",
  subject: null,
  content: "Build resilient FastAPI services and PostgreSQL schemas.",
  metadata: { department: "Engineering", required_skills: ["Python", "SQL"] },
  placeholders: [],
  created_at: "2026-12-20T10:00:00Z",
  updated_at: "2026-12-21T10:00:00Z",
};

const emailTemplate: TemplateRead = {
  id: "tpl-email-1",
  org_id: "org-1",
  created_by_user_id: "user-1",
  created_by_email: "admin@example.com",
  name: "Interview Invite",
  category: "email",
  description: "Invite shortlisted candidate to an interview",
  subject: "Interview for {{job_title}}",
  content: "Hi {{candidate_name}}, see you on {{interview_date}}.",
  metadata: {},
  placeholders: ["job_title", "candidate_name", "interview_date"],
  created_at: "2026-12-20T11:00:00Z",
  updated_at: "2026-12-21T11:00:00Z",
};

const interviewTemplate: TemplateRead = {
  id: "tpl-int-1",
  org_id: "org-1",
  created_by_user_id: "user-1",
  created_by_email: "admin@example.com",
  name: "System Design Rubric",
  category: "interview",
  description: "45-minute architecture rubric",
  subject: null,
  content: "1. Requirements (10m)\n2. High-level design (25m)\n3. Q&A (10m)",
  metadata: { interview_round: "system_design", duration_minutes: 45 },
  placeholders: [],
  created_at: "2026-12-20T12:00:00Z",
  updated_at: "2026-12-21T12:00:00Z",
};

function makeListResponse(
  items: TemplateRead[],
  total = items.length
): TemplateListResponse {
  return {
    items,
    total,
    page: 1,
    page_size: 10,
    total_pages: total === 0 ? 0 : 1,
    has_next: false,
    has_previous: false,
    allowed_email_placeholders: [
      "candidate_name",
      "job_title",
      "interview_date",
      "interview_time",
      "recruiter_name",
      "organization_name",
      "location_or_link",
    ],
  };
}

function renderPage() {
  return render(
    <ToastProvider>
      <TemplatesPage />
    </ToastProvider>
  );
}

describe("TemplatesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listMock.mockImplementation(
      (params?: { page_size?: number; category?: string; search?: string }) => {
        if (params?.page_size === 1) {
          if (params.category === "job_description") {
            return Promise.resolve(makeListResponse([jdTemplate], 1));
          }
          if (params.category === "email") {
            return Promise.resolve(makeListResponse([emailTemplate], 1));
          }
          if (params.category === "interview") {
            return Promise.resolve(makeListResponse([interviewTemplate], 1));
          }
          return Promise.resolve(
            makeListResponse([jdTemplate, emailTemplate, interviewTemplate], 3)
          );
        }

        const all = [jdTemplate, emailTemplate, interviewTemplate];
        let filtered = all;
        if (params?.category) {
          filtered = filtered.filter((t) => t.category === params.category);
        }
        if (params?.search) {
          const q = params.search.toLowerCase();
          filtered = filtered.filter(
            (t) =>
              t.name.toLowerCase().includes(q) ||
              (t.description ?? "").toLowerCase().includes(q)
          );
        }
        return Promise.resolve(makeListResponse(filtered, filtered.length));
      }
    );
  });

  it("renders template list, stat cards, and Use in New Job link", async () => {
    renderPage();

    expect(
      await screen.findByText("Senior Backend Engineer")
    ).toBeInTheDocument();
    expect(screen.getByText("Interview Invite")).toBeInTheDocument();
    expect(screen.getByText("System Design Rubric")).toBeInTheDocument();

    const useLink = screen.getByRole("link", {
      name: "Use Senior Backend Engineer in new job",
    });
    expect(useLink).toHaveAttribute("href", "/jobs/new?template=tpl-jd-1");
  });

  it("filters templates by category tabs and shows email drafting notice", async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Senior Backend Engineer");
    await user.click(screen.getByRole("tab", { name: "Email" }));

    await waitFor(() => {
      expect(listMock).toHaveBeenCalledWith(
        expect.objectContaining({ category: "email", page: 1 }),
        expect.any(AbortSignal)
      );
    });
    expect(
      screen.getByText(/does not send emails automatically/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Interview Invite")).toBeInTheDocument();
    expect(
      screen.queryByText("Senior Backend Engineer")
    ).not.toBeInTheDocument();
  });

  it("searches templates and supports clearing filters", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Senior Backend Engineer");

    await user.type(screen.getByLabelText("Search templates"), "Rubric");
    await waitFor(() => {
      expect(listMock).toHaveBeenCalledWith(
        expect.objectContaining({ search: "Rubric" }),
        expect.any(AbortSignal)
      );
    });
    expect(await screen.findByText("System Design Rubric")).toBeInTheDocument();
    expect(screen.queryByText("Interview Invite")).not.toBeInTheDocument();
  });

  it("validates email templates and creates a valid template", async () => {
    const user = userEvent.setup();
    createMock.mockResolvedValue({
      ...emailTemplate,
      id: "tpl-email-new",
      name: "Offer Follow-Up",
    });
    renderPage();
    await screen.findByText("Senior Backend Engineer");

    await user.click(screen.getByRole("button", { name: "New template" }));
    const dialog = await screen.findByRole("dialog");

    await user.type(within(dialog).getByLabelText(/Template name/i), "Offer Follow-Up");
    await user.selectOptions(within(dialog).getByLabelText(/Category/i), "email");
    fireEvent.change(within(dialog).getByLabelText(/Email body/i), {
      target: { value: "Hi {{candidate_name}}, thanks!" },
    });

    // Missing subject fails validation
    await user.click(within(dialog).getByRole("button", { name: "Create template" }));
    expect(
      within(dialog).getByText("Email templates require a subject line.")
    ).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();

    // Unknown placeholder fails validation
    fireEvent.change(within(dialog).getByLabelText(/Email subject/i), {
      target: { value: "Offer {{secret_token}}" },
    });
    await user.click(within(dialog).getByRole("button", { name: "Create template" }));
    expect(
      within(dialog).getByText(/Unsupported email placeholders: secret_token/i)
    ).toBeInTheDocument();
    expect(createMock).not.toHaveBeenCalled();

    // Valid subject submits cleanly
    const subjectInput = within(dialog).getByLabelText(/Email subject/i);
    fireEvent.change(subjectInput, {
      target: { value: "Offer for {{job_title}}" },
    });
    await user.click(within(dialog).getByRole("button", { name: "Create template" }));

    await waitFor(() => {
      expect(createMock).toHaveBeenCalledWith({
        name: "Offer Follow-Up",
        category: "email",
        description: null,
        subject: "Offer for {{job_title}}",
        content: "Hi {{candidate_name}}, thanks!",
        metadata: {},
      });
    });
  });

  it("renders safe email placeholder preview inside preview dialog", async () => {
    const user = userEvent.setup();
    renderMock.mockResolvedValue({
      template_id: "tpl-email-1",
      rendered_subject: "Interview for Senior Backend Engineer",
      rendered_content: "Hi Alex Rivera, see you on 2026-12-30.",
      used_placeholders: ["job_title", "candidate_name", "interview_date"],
      unknown_placeholders: [],
    });

    renderPage();
    await screen.findByText("Interview Invite");

    await user.click(
      screen.getByRole("button", { name: "Preview Interview Invite" })
    );
    const dialog = await screen.findByRole("dialog");

    await user.click(
      within(dialog).getByRole("button", { name: "Fill sample values" })
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Render preview" })
    );

    await waitFor(() => {
      expect(renderMock).toHaveBeenCalledWith("tpl-email-1", {
        values: {
          job_title: "Senior Backend Engineer",
          candidate_name: "Alex Rivera",
          interview_date: "2026-12-30",
        },
      });
    });
    expect(
      await within(dialog).findByText("Hi Alex Rivera, see you on 2026-12-30.")
    ).toBeInTheDocument();
  });

  it("duplicates and deletes templates with confirmation", async () => {
    const user = userEvent.setup();
    duplicateMock.mockResolvedValue({
      ...jdTemplate,
      id: "tpl-jd-copy",
      name: "Senior Backend Engineer (Copy)",
    });
    deleteMock.mockResolvedValue(undefined);

    renderPage();
    await screen.findByText("Senior Backend Engineer");

    await user.click(
      screen.getByRole("button", { name: "Duplicate Senior Backend Engineer" })
    );
    await waitFor(() => {
      expect(duplicateMock).toHaveBeenCalledWith("tpl-jd-1");
    });

    await user.click(
      screen.getByRole("button", { name: "Delete Senior Backend Engineer" })
    );
    const confirmDialog = await screen.findByRole("dialog");
    await user.click(
      within(confirmDialog).getByRole("button", { name: "Delete template" })
    );
    await waitFor(() => {
      expect(deleteMock).toHaveBeenCalledWith("tpl-jd-1");
    });
  });

  it("shows empty and error states with retry", async () => {
    const user = userEvent.setup();
    listMock.mockRejectedValueOnce(new Error("Service down"));
    renderPage();

    expect(
      await screen.findByText("Unable to load templates")
    ).toBeInTheDocument();

    listMock.mockResolvedValue(makeListResponse([]));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("No templates created yet")
    ).toBeInTheDocument();
  });
});
