import {
  isExtractionActive,
  isProcessingActive,
} from "@/lib/resumes/labels";
import type {
  CandidateDetail,
  CandidateSummary,
} from "@/lib/types/api";

export function isCandidateSummaryActive(
  candidate: CandidateSummary
): boolean {
  if (isExtractionActive(candidate.extraction_status)) return true;
  return candidate.latest_resume
    ? isProcessingActive(candidate.latest_resume.processing_status)
    : false;
}

export function isCandidateDetailActive(candidate: CandidateDetail): boolean {
  if (isExtractionActive(candidate.extraction_status)) return true;
  return candidate.resumes.some(
    (resume) =>
      isProcessingActive(resume.processing_status) ||
      isExtractionActive(resume.extraction.extraction_status)
  );
}
