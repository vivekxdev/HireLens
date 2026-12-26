import * as React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ScheduleInterviewDialog } from "@/components/interviews/schedule-interview-dialog";
import { ToastProvider } from "@/components/ui";
import { templatesApi } from "@/lib/api/services";
import type { InterviewMemberRead } from "@/lib/types/api";

vi.mock("@/lib/api/services", () => ({
  interviewsApi: {
    create: vi.fn(),
    update: vi.fn(),
  },
  templatesApi: {
    list: vi.fn(),
  },
}));

const alice: InterviewMemberRead = {
  id: "member-1",
  email: "alice@acme.example.com",
  role: "recruiter",
};
const bob: InterviewMemberRead = {
  id: "member-2",
  email: "bob@acme.example.com",
  role: "admin",
};

function renderDialog(
  props: Partial<React.ComponentProps<typeof ScheduleInterviewDialog>> & {
    open: boolean;
    members: InterviewMemberRead[];
  }
) {
  return render(
    <ToastProvider>
      <ScheduleInterviewDialog
        onClose={props.onClose ?? vi.fn()}
        onSaved={props.onSaved ?? vi.fn()}
        jobs={props.jobs ?? [{ id: "job-1", label: "Platform Engineer" }]}
        candidates={
          props.candidates ?? [{ id: "cand-1", label: "Ada Lovelace" }]
        }
        {...props}
      />
    </ToastProvider>
  );
}

describe("ScheduleInterviewDialog state stability and dirty protection", () => {
  beforeEach(() => {
    vi.mocked(templatesApi.list).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      page_size: 50,
      total_pages: 0,
      has_next: false,
      has_previous: false,
      allowed_email_placeholders: [],
    });
  });

  it("preserves entered values and valid selected interviewer when members reference changes while open", async () => {
    const user = userEvent.setup();
    const { rerender } = renderDialog({
      open: true,
      members: [alice, bob],
    });

    const titleInput = screen.getByLabelText(/interview title/i);
    const interviewerSelect = screen.getByLabelText(/interviewer/i);

    await user.type(titleInput, "System Design Round");
    await user.selectOptions(interviewerSelect, "member-2");

    // Re-render with a fresh array reference containing the same members.
    rerender(
      <ToastProvider>
        <ScheduleInterviewDialog
          open
          onClose={vi.fn()}
          onSaved={vi.fn()}
          jobs={[{ id: "job-1", label: "Platform Engineer" }]}
          candidates={[{ id: "cand-1", label: "Ada Lovelace" }]}
          members={[{ ...alice }, { ...bob }]}
        />
      </ToastProvider>
    );

    expect(screen.getByLabelText(/interview title/i)).toHaveValue(
      "System Design Round"
    );
    expect(screen.getByLabelText(/interviewer/i)).toHaveValue("member-2");
    expect(
      screen.queryByText(/no longer available/i)
    ).not.toBeInTheDocument();
  });

  it("clears interviewer and warns when selected member is removed while keeping other inputs", async () => {
    const user = userEvent.setup();
    const { rerender } = renderDialog({
      open: true,
      members: [alice, bob],
    });

    await user.type(screen.getByLabelText(/interview title/i), "Final Panel");
    await user.selectOptions(screen.getByLabelText(/interviewer/i), "member-2");

    rerender(
      <ToastProvider>
        <ScheduleInterviewDialog
          open
          onClose={vi.fn()}
          onSaved={vi.fn()}
          jobs={[{ id: "job-1", label: "Platform Engineer" }]}
          candidates={[{ id: "cand-1", label: "Ada Lovelace" }]}
          members={[alice]}
        />
      </ToastProvider>
    );

    await waitFor(() =>
      expect(screen.getByLabelText(/interviewer/i)).toHaveValue("")
    );
    expect(screen.getByLabelText(/interview title/i)).toHaveValue("Final Panel");
    expect(
      screen.getByText(/previously selected interviewer is no longer available/i)
    ).toBeInTheDocument();
  });

  it("warns before discarding dirty changes and resets cleanly on close and reopen", async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    const { rerender } = renderDialog({
      open: true,
      onClose,
      members: [alice],
    });

    await user.type(screen.getByLabelText(/interview title/i), "Draft Title");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    const confirmDialog = await screen.findByRole("dialog", {
      name: /discard unsaved changes/i,
    });
    await user.click(
      within(confirmDialog).getByRole("button", { name: "Keep editing" })
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/interview title/i)).toHaveValue("Draft Title");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    const confirmAgain = await screen.findByRole("dialog", {
      name: /discard unsaved changes/i,
    });
    await user.click(
      within(confirmAgain).getByRole("button", { name: "Discard changes" })
    );
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <ToastProvider>
        <ScheduleInterviewDialog
          open={false}
          onClose={onClose}
          onSaved={vi.fn()}
          jobs={[{ id: "job-1", label: "Platform Engineer" }]}
          candidates={[{ id: "cand-1", label: "Ada Lovelace" }]}
          members={[alice]}
        />
      </ToastProvider>
    );
    rerender(
      <ToastProvider>
        <ScheduleInterviewDialog
          open
          onClose={onClose}
          onSaved={vi.fn()}
          jobs={[{ id: "job-1", label: "Platform Engineer" }]}
          candidates={[{ id: "cand-1", label: "Ada Lovelace" }]}
          members={[alice]}
        />
      </ToastProvider>
    );

    expect(screen.getByLabelText(/interview title/i)).toHaveValue("");
    await waitFor(() =>
      expect(vi.mocked(templatesApi.list)).toHaveBeenCalledTimes(2)
    );
  });
});
