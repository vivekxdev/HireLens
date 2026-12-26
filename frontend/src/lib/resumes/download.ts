import { resumesApi } from "@/lib/api/services";

function safeDownloadFilename(filename: string | null | undefined): string {
  const raw = (filename ?? "").trim();
  const base = raw.split(/[/\\]/).pop() ?? "";
  const cleaned = base.replace(/[\r\n"]/g, "").trim();
  if (!cleaned) return "resume.pdf";
  return cleaned.toLowerCase().endsWith(".pdf") ? cleaned : `${cleaned}.pdf`;
}

/**
 * Fetches a resume PDF using the authenticated API client and triggers a
 * browser download, revoking the temporary object URL promptly afterwards.
 */
export async function triggerResumeDownload(
  resumeId: string,
  filename?: string | null,
  signal?: AbortSignal
): Promise<void> {
  const blob = await resumesApi.download(resumeId, signal);
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = safeDownloadFilename(filename);
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // Allow browser download dispatch to consume the blob URL before cleanup.
    window.setTimeout(() => {
      if (typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(objectUrl);
      }
    }, 1000);
  }
}
