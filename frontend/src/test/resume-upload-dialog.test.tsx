import * as React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UploadResumesDialog } from "@/components/jobs/upload-resumes-dialog";
import { ToastProvider } from "@/components/ui/toast";
import { resumesApi } from "@/lib/api/services";
import {
  MAX_RESUME_FILE_SIZE_BYTES,
  UPLOAD_BATCH_POLL_INTERVAL_MS,
} from "@/lib/resumes/labels";
import type { ResumeUploadResponse } from "@/lib/types/api";
import { makeUploadBatch } from "@/test/resumes-fixtures";

vi.mock("@/lib/api/services", () => ({
  resumesApi: {
    upload: vi.fn(),
    getUploadBatch: vi.fn(),
  },
}));

const uploadMock = vi.mocked(resumesApi.upload);
const getUploadBatchMock = vi.mocked(resumesApi.getUploadBatch);

function pdfFile(name = "ada.pdf", content = "%PDF-1.4"): File {
  return new File([content], name, { type: "application/pdf" });
}

function acceptedPendingResponse(): ResumeUploadResponse {
  return {
    batch: makeUploadBatch({
      total_files: 1,
      accepted_files: 1,
      rejected_files: 0,
      completed_files: 0,
      failed_files: 0,
      updated_at: "2026-12-20T10:00:00Z",
    }),
    results: [
      {
        filename: "ada.pdf",
        status: "accepted",
        resume_id: "resume-1",
        reason: null,
      },
    ],
  };
}

function renderDialog(
  props: React.ComponentProps<typeof UploadResumesDialog>
) {
  return render(
    <ToastProvider>
      <UploadResumesDialog {...props} />
    </ToastProvider>
  );
}

describe("UploadResumesDialog", () => {
  beforeEach(() => {
    uploadMock.mockReset();
    getUploadBatchMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("selects, sizes, removes files, requires a job, uploads, and shows duplicate results", async () => {
    const onClose = vi.fn();
    const onUploaded = vi.fn();
    const response: ResumeUploadResponse = {
      batch: makeUploadBatch({
        total_files: 2,
        accepted_files: 1,
        rejected_files: 1,
        completed_files: 1,
        failed_files: 0,
      }),
      results: [
        {
          filename: "ada.pdf",
          status: "accepted",
          resume_id: "resume-1",
          reason: null,
        },
        {
          filename: "ada-copy.pdf",
          status: "rejected",
          resume_id: null,
          reason: "Duplicate resume already exists for this job",
        },
      ],
    };
    uploadMock.mockResolvedValueOnce(response);
    const user = userEvent.setup({ applyAccept: false });
    renderDialog({
      jobs: [
        { id: "job-1", title: "Senior Backend Engineer" },
        { id: "job-2", title: "Data Engineer" },
      ],
      onClose,
      onUploaded,
    });

    const dialog = screen.getByRole("dialog", { name: "Upload resumes" });
    const ada = pdfFile("ada.pdf", "12345");
    const grace = pdfFile("grace.pdf", "1234567890");
    await user.upload(within(dialog).getByLabelText(/Resume PDF files/), [
      ada,
      grace,
    ]);

    expect(within(dialog).getByText("ada.pdf")).toBeInTheDocument();
    expect(within(dialog).getByText("grace.pdf")).toBeInTheDocument();
    expect(within(dialog).getByText("5 B")).toBeInTheDocument();
    expect(within(dialog).getByText("10 B")).toBeInTheDocument();
    expect(within(dialog).getByText(/2 files · 15 B/)).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Remove grace.pdf" })
    );
    expect(within(dialog).queryByText("grace.pdf")).not.toBeInTheDocument();
    expect(within(dialog).getByText(/1 file · 5 B/)).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Upload PDFs" })
    );
    expect(
      await within(dialog).findByText("Select a job before uploading.")
    ).toBeInTheDocument();
    expect(uploadMock).not.toHaveBeenCalled();

    await user.selectOptions(within(dialog).getByLabelText(/^Job/), "job-2");
    await user.click(
      within(dialog).getByRole("button", { name: "Upload PDFs" })
    );

    await waitFor(() =>
      expect(uploadMock).toHaveBeenCalledWith("job-2", [ada])
    );
    expect(
      await within(dialog).findByText("Upload complete: 1 accepted, 1 rejected")
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Accepted")).toBeInTheDocument();
    expect(within(dialog).getByText("Rejected")).toBeInTheDocument();
    expect(within(dialog).getByText("Duplicate")).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Duplicate resume already exists for this job"
      )
    ).toBeInTheDocument();
    expect(onUploaded).toHaveBeenCalledWith(response);

    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports drag and drop and validates file type, size, count, and empty files", async () => {
    const onClose = vi.fn();
    uploadMock.mockResolvedValueOnce({
      batch: makeUploadBatch({
        total_files: 1,
        accepted_files: 0,
        rejected_files: 1,
        completed_files: 0,
        failed_files: 0,
      }),
      results: [
        {
          filename: "valid.pdf",
          status: "rejected",
          resume_id: null,
          reason: "Duplicate resume already exists for this job",
        },
      ],
    });
    const user = userEvent.setup({ applyAccept: false });
    renderDialog({
      job: { id: "job-1", title: "Senior Backend Engineer" },
      onClose,
    });

    const dialog = screen.getByRole("dialog", { name: "Upload resumes" });
    const dropZone = within(dialog).getByRole("group", {
      name: "PDF drop zone",
    });
    const validPdf = pdfFile("valid.pdf");

    fireEvent.drop(dropZone, { dataTransfer: { files: [validPdf] } });
    expect(within(dialog).getByText("valid.pdf")).toBeInTheDocument();

    const textFile = new File(["notes"], "notes.txt", {
      type: "text/plain",
    });
    fireEvent.drop(dropZone, { dataTransfer: { files: [textFile] } });
    expect(
      within(dialog).getByText("Only PDF files are allowed.")
    ).toBeInTheDocument();
    expect(within(dialog).queryByText("valid.pdf")).not.toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Upload PDFs" })
    );
    expect(uploadMock).not.toHaveBeenCalled();

    const largePdf = pdfFile("large.pdf");
    Object.defineProperty(largePdf, "size", {
      value: MAX_RESUME_FILE_SIZE_BYTES + 1,
    });
    fireEvent.drop(dropZone, { dataTransfer: { files: [largePdf] } });
    expect(
      within(dialog).getByText(
        "large.pdf is larger than the 10 MB file size limit."
      )
    ).toBeInTheDocument();

    const tooMany = Array.from({ length: 21 }, (_, index) =>
      pdfFile(`bulk-${index + 1}.pdf`, `%PDF-${index}`)
    );
    fireEvent.drop(dropZone, { dataTransfer: { files: tooMany } });
    expect(
      within(dialog).getByText(
        "You can upload up to 20 PDF files at a time."
      )
    ).toBeInTheDocument();

    const emptyPdf = new File([], "empty.pdf", {
      type: "application/pdf",
    });
    fireEvent.drop(dropZone, { dataTransfer: { files: [emptyPdf] } });
    expect(
      within(dialog).getByText(
        "empty.pdf is empty and cannot be uploaded."
      )
    ).toBeInTheDocument();

    fireEvent.drop(dropZone, { dataTransfer: { files: [validPdf] } });
    expect(
      within(dialog).queryByText(
        "empty.pdf is empty and cannot be uploaded."
      )
    ).not.toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "Upload PDFs" })
    );
    await waitFor(() =>
      expect(uploadMock).toHaveBeenCalledWith("job-1", [validPdf])
    );
    expect(
      await within(dialog).findByText("Upload complete: 0 accepted, 1 rejected")
    ).toBeInTheDocument();
  });

  it("shows an API failure inside the dialog and keeps upload available", async () => {
    uploadMock.mockRejectedValueOnce(new Error("Upload service unavailable"));
    const user = userEvent.setup();
    renderDialog({
      job: { id: "job-1", title: "Senior Backend Engineer" },
      onClose: vi.fn(),
    });

    const dialog = screen.getByRole("dialog", { name: "Upload resumes" });
    await user.upload(
      within(dialog).getByLabelText(/Resume PDF files/),
      pdfFile()
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Upload PDFs" })
    );

    expect(
      await within(dialog).findByText("Upload service unavailable")
    ).toBeInTheDocument();
    expect(screen.getByText("Resume upload failed")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Upload PDFs" })
    ).toBeEnabled();
  });

  it("polls batch progress until terminal and stops further requests", async () => {
    vi.useFakeTimers();
    uploadMock.mockResolvedValueOnce(acceptedPendingResponse());
    getUploadBatchMock.mockResolvedValueOnce(
      makeUploadBatch({
        accepted_files: 1,
        completed_files: 1,
        failed_files: 0,
        updated_at: "2026-12-20T10:01:00Z",
      })
    );
    renderDialog({
      job: { id: "job-1", title: "Senior Backend Engineer" },
      onClose: vi.fn(),
    });

    const dialog = screen.getByRole("dialog", { name: "Upload resumes" });
    fireEvent.change(within(dialog).getByLabelText(/Resume PDF files/), {
      target: { files: [pdfFile()] },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Upload PDFs" })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(
      within(dialog).getByText("Upload complete: 1 accepted, 0 rejected")
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText("0 of 1 accepted files processed")
    ).toBeInTheDocument();
    expect(getUploadBatchMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(UPLOAD_BATCH_POLL_INTERVAL_MS);
    });

    expect(getUploadBatchMock).toHaveBeenCalledTimes(1);
    expect(getUploadBatchMock).toHaveBeenCalledWith(
      "batch-1",
      expect.anything()
    );
    expect(
      within(dialog).getByText("1 of 1 accepted files processed")
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText("Batch processing finished.")
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(UPLOAD_BATCH_POLL_INTERVAL_MS * 3);
    });
    expect(getUploadBatchMock).toHaveBeenCalledTimes(1);
  });

  it("pauses batch polling on failure and retries batch status manually", async () => {
    vi.useFakeTimers();
    uploadMock.mockResolvedValueOnce(acceptedPendingResponse());
    getUploadBatchMock
      .mockRejectedValueOnce(new Error("Status service offline"))
      .mockResolvedValueOnce(
        makeUploadBatch({
          accepted_files: 1,
          completed_files: 1,
          failed_files: 0,
          updated_at: "2026-12-20T10:01:00Z",
        })
      );
    renderDialog({
      job: { id: "job-1", title: "Senior Backend Engineer" },
      onClose: vi.fn(),
    });

    const dialog = screen.getByRole("dialog", { name: "Upload resumes" });
    fireEvent.change(within(dialog).getByLabelText(/Resume PDF files/), {
      target: { files: [pdfFile()] },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Upload PDFs" })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(UPLOAD_BATCH_POLL_INTERVAL_MS);
    });

    expect(getUploadBatchMock).toHaveBeenCalledTimes(1);
    expect(
      within(dialog).getByText("Batch progress unavailable")
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText("Status service offline")
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(UPLOAD_BATCH_POLL_INTERVAL_MS * 3);
    });
    expect(getUploadBatchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Retry batch status" })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(getUploadBatchMock).toHaveBeenCalledTimes(2);
    expect(
      within(dialog).getByText("Batch processing finished.")
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByText("Batch progress unavailable")
    ).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(UPLOAD_BATCH_POLL_INTERVAL_MS * 2);
    });
    expect(getUploadBatchMock).toHaveBeenCalledTimes(2);
  });

  it("shows a warning when no active jobs are available", () => {
    renderDialog({ jobs: [], onClose: vi.fn() });

    const dialog = screen.getByRole("dialog", { name: "Upload resumes" });
    expect(
      within(dialog).getByText("No active jobs available")
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Create or reopen a job before uploading resumes."
      )
    ).toBeInTheDocument();
  });
});
