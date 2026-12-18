from __future__ import annotations

import re
from dataclasses import dataclass
from typing import BinaryIO

from pypdf import PdfReader

_CONTROL_CHARACTERS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_HORIZONTAL_WHITESPACE = re.compile(r"[ \t]+")


class PDFExtractionError(Exception):
    """A safe, user-facing PDF validation or extraction failure."""


@dataclass(frozen=True)
class PDFInspection:
    page_count: int


@dataclass(frozen=True)
class PDFExtractionResult:
    text: str
    page_count: int


def _normalize_page_text(text: str) -> str:
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    normalized = _CONTROL_CHARACTERS.sub("", normalized)
    lines: list[str] = []
    for raw_line in normalized.split("\n"):
        lines.append(_HORIZONTAL_WHITESPACE.sub(" ", raw_line).strip())
    while lines and not lines[0]:
        lines.pop(0)
    while lines and not lines[-1]:
        lines.pop()
    collapsed: list[str] = []
    for line in lines:
        if not line and collapsed and not collapsed[-1]:
            continue
        collapsed.append(line)
    return "\n".join(collapsed)


class PDFExtractionService:
    def __init__(
        self,
        *,
        max_pages: int = 50,
        max_extracted_text_chars: int = 2_000_000,
    ) -> None:
        if max_pages < 1:
            raise ValueError("max_pages must be at least 1")
        if max_extracted_text_chars < 1:
            raise ValueError("max_extracted_text_chars must be at least 1")
        self._max_pages = max_pages
        self._max_extracted_text_chars = max_extracted_text_chars

    def check_signature(self, stream: BinaryIO) -> None:
        try:
            stream.seek(0)
            header = stream.read(5)
            stream.seek(0)
        except Exception as exc:
            raise PDFExtractionError("Invalid or corrupted PDF") from exc
        if header != b"%PDF-":
            raise PDFExtractionError("Invalid PDF signature")

    def inspect(self, stream: BinaryIO) -> PDFInspection:
        reader = self._open_reader(stream)
        pages = self._load_pages(reader)
        return PDFInspection(page_count=len(pages))

    def extract(self, stream: BinaryIO) -> PDFExtractionResult:
        reader = self._open_reader(stream)
        pages = self._load_pages(reader)
        chunks: list[str] = []
        total_chars = 0
        for page in pages:
            try:
                raw_text = page.extract_text() or ""
            except Exception as exc:
                raise PDFExtractionError(
                    "Text extraction failed for this PDF"
                ) from exc
            normalized = _normalize_page_text(raw_text)
            if not normalized:
                continue
            if total_chars + len(normalized) > self._max_extracted_text_chars:
                raise PDFExtractionError(
                    "Extracted text exceeds the maximum allowed length"
                )
            chunks.append(normalized)
            total_chars += len(normalized)
        if not chunks:
            raise PDFExtractionError(
                "No extractable text found; the PDF may be scanned or image-only"
            )
        return PDFExtractionResult(
            text="\n\n".join(chunks),
            page_count=len(pages),
        )

    def _open_reader(self, stream: BinaryIO) -> PdfReader:
        try:
            self.check_signature(stream)
            reader = PdfReader(stream, strict=True)
        except PDFExtractionError:
            raise
        except Exception as exc:
            raise PDFExtractionError("Invalid or corrupted PDF") from exc

        try:
            encrypted = reader.is_encrypted
        except Exception as exc:
            raise PDFExtractionError("Invalid or corrupted PDF") from exc
        if encrypted:
            raise PDFExtractionError("Encrypted PDFs are not supported")
        return reader

    def _load_pages(self, reader: PdfReader) -> list:
        try:
            declared_count = reader.trailer["/Root"]["/Pages"]["/Count"]
        except Exception:
            declared_count = None
        if isinstance(declared_count, int) and declared_count > self._max_pages:
            raise PDFExtractionError(
                f"PDF exceeds the maximum allowed page count of {self._max_pages}"
            )
        try:
            pages = list(reader.pages)
        except Exception as exc:
            raise PDFExtractionError("Invalid or corrupted PDF") from exc
        if not pages:
            raise PDFExtractionError("PDF has no pages")
        if len(pages) > self._max_pages:
            raise PDFExtractionError(
                f"PDF exceeds the maximum allowed page count of {self._max_pages}"
            )
        return pages
