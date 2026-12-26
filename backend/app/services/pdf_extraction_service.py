from __future__ import annotations

import re
import time
from contextlib import contextmanager
from dataclasses import dataclass
from typing import BinaryIO, Iterator

from pypdf import PdfReader, get_configuration, overwrite_configuration

_CONTROL_CHARACTERS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_HORIZONTAL_WHITESPACE = re.compile(r"[ \t]+")
_DEFAULT_MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024
_DEFAULT_MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024
_DEFAULT_MAX_EXTRACTION_SECONDS = 30.0
_PARSER_MIN_FLOOR_BYTES = 64 * 1024


@contextmanager
def _scoped_pypdf_limits(limit_bytes: int) -> Iterator[None]:
    """Apply tightened, context-local pypdf decompression limits without mutating legacy globals."""
    previous = get_configuration()
    # Keep a modest parser floor so tiny test thresholds still let page-level checks raise clearly.
    effective_limit = min(_DEFAULT_MAX_DECOMPRESSED_BYTES, max(limit_bytes, _PARSER_MIN_FLOOR_BYTES))
    overwrite_configuration(
        configuration=previous,
        zlib_maximum_output_length=min(previous.zlib_maximum_output_length, effective_limit),
        brotli_maximum_output_length=min(previous.brotli_maximum_output_length, effective_limit),
        lzw_maximum_output_length=min(previous.lzw_maximum_output_length, effective_limit),
        run_length_maximum_output_length=min(previous.run_length_maximum_output_length, effective_limit),
        jbig2_maximum_output_length=min(previous.jbig2_maximum_output_length, effective_limit),
        maximum_declared_stream_length=min(previous.maximum_declared_stream_length, effective_limit),
        array_based_stream_maximum_output_length=min(
            previous.array_based_stream_maximum_output_length, effective_limit
        ),
        image_maximum_buffer_size=min(previous.image_maximum_buffer_size, effective_limit),
    )
    try:
        yield
    finally:
        overwrite_configuration(configuration=previous)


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
        max_file_size_bytes: int = _DEFAULT_MAX_FILE_SIZE_BYTES,
        max_decompressed_bytes: int = _DEFAULT_MAX_DECOMPRESSED_BYTES,
        max_extraction_seconds: float | None = _DEFAULT_MAX_EXTRACTION_SECONDS,
    ) -> None:
        if max_pages < 1:
            raise ValueError("max_pages must be at least 1")
        if max_extracted_text_chars < 1:
            raise ValueError("max_extracted_text_chars must be at least 1")
        if max_file_size_bytes < 1:
            raise ValueError("max_file_size_bytes must be at least 1")
        if max_decompressed_bytes < 1:
            raise ValueError("max_decompressed_bytes must be at least 1")
        if max_extraction_seconds is not None and max_extraction_seconds <= 0:
            raise ValueError("max_extraction_seconds must be positive")
        self._max_pages = max_pages
        self._max_extracted_text_chars = max_extracted_text_chars
        self._max_file_size_bytes = max_file_size_bytes
        self._max_decompressed_bytes = max_decompressed_bytes
        self._max_extraction_seconds = max_extraction_seconds

    def check_signature(self, stream: BinaryIO) -> None:
        try:
            stream.seek(0)
            header = stream.read(5)
            stream.seek(0)
        except Exception as exc:
            raise PDFExtractionError("Invalid or corrupted PDF") from exc
        if header != b"%PDF-":
            raise PDFExtractionError("Invalid PDF signature")

    def _check_stream_size(self, stream: BinaryIO) -> None:
        try:
            stream.seek(0, 2)
            size = stream.tell()
            stream.seek(0)
        except Exception as exc:
            raise PDFExtractionError("Invalid or corrupted PDF") from exc
        if size > self._max_file_size_bytes:
            raise PDFExtractionError("PDF exceeds the maximum allowed file size")

    def _check_page_content_length(self, page) -> None:
        try:
            contents = page.get("/Contents")
            if contents is None:
                return
            items = contents if isinstance(contents, list) else [contents]
            for item in items:
                obj = item.get_object() if hasattr(item, "get_object") else item
                declared_length = (
                    obj.get("/Length") if hasattr(obj, "get") else None
                )
                if hasattr(declared_length, "get_object"):
                    declared_length = declared_length.get_object()
                if (
                    isinstance(declared_length, int)
                    and declared_length > self._max_decompressed_bytes
                ):
                    raise PDFExtractionError(
                        "PDF content stream exceeds the maximum allowed size"
                    )
                raw_data = getattr(obj, "_data", None)
                if (
                    isinstance(raw_data, (bytes, bytearray))
                    and len(raw_data) > self._max_decompressed_bytes
                ):
                    raise PDFExtractionError(
                        "PDF content stream exceeds the maximum allowed size"
                    )
        except PDFExtractionError:
            raise
        except Exception:
            # Malformed stream metadata will be handled by pypdf during extraction.
            return

    def inspect(self, stream: BinaryIO) -> PDFInspection:
        with _scoped_pypdf_limits(self._max_decompressed_bytes):
            reader = self._open_reader(stream)
            pages = self._load_pages(reader)
            return PDFInspection(page_count=len(pages))

    def extract(self, stream: BinaryIO) -> PDFExtractionResult:
        started_at = time.monotonic()
        with _scoped_pypdf_limits(self._max_decompressed_bytes):
            reader = self._open_reader(stream)
            pages = self._load_pages(reader)
            chunks: list[str] = []
            total_chars = 0
            for page in pages:
                if (
                    self._max_extraction_seconds is not None
                    and (time.monotonic() - started_at) > self._max_extraction_seconds
                ):
                    raise PDFExtractionError(
                        "PDF text extraction exceeded the maximum allowed time"
                    )
                self._check_page_content_length(page)
                try:
                    raw_text = page.extract_text() or ""
                except PDFExtractionError:
                    raise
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
            self._check_stream_size(stream)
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
