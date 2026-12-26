from __future__ import annotations

from io import BytesIO

import pytest

from app.services.pdf_extraction_service import (
    PDFExtractionError,
    PDFExtractionService,
)


def test_inspect_counts_pages_without_extracting(make_pdf):
    service = PDFExtractionService(max_pages=5)
    pdf = make_pdf(["First page", None, "Third page"])

    inspection = service.inspect(BytesIO(pdf))

    assert inspection.page_count == 3


def test_extract_returns_normalized_text_from_multiple_pages(make_pdf):
    service = PDFExtractionService()
    pdf = make_pdf(["  Candidate Name  \n\n  Python   Engineer ", "Second page"])

    result = service.extract(BytesIO(pdf))

    assert result.page_count == 2
    assert result.text == "Candidate Name\nPython Engineer\n\nSecond page"


def test_extract_skips_blank_pages_but_counts_them(make_pdf):
    service = PDFExtractionService()
    pdf = make_pdf([None, "Extractable text", None])

    result = service.extract(BytesIO(pdf))

    assert result.page_count == 3
    assert result.text == "Extractable text"


def test_blank_or_scanned_pdf_fails_extraction(make_pdf):
    service = PDFExtractionService()
    pdf = make_pdf([None, None])

    assert service.inspect(BytesIO(pdf)).page_count == 2
    with pytest.raises(PDFExtractionError) as exc_info:
        service.extract(BytesIO(pdf))
    assert str(exc_info.value) == (
        "No extractable text found; the PDF may be scanned or image-only"
    )


def test_check_signature_accepts_pdf_header_without_parsing(make_pdf):
    service = PDFExtractionService()
    pdf = make_pdf(["Signature only"])

    service.check_signature(BytesIO(pdf))

    with pytest.raises(PDFExtractionError, match="Invalid PDF signature"):
        service.check_signature(BytesIO(b"not a pdf at all"))


def test_invalid_signature_is_rejected():
    service = PDFExtractionService()

    with pytest.raises(PDFExtractionError, match="Invalid PDF signature"):
        service.inspect(BytesIO(b"not a pdf at all"))


def test_corrupted_pdf_is_rejected():
    service = PDFExtractionService()

    with pytest.raises(PDFExtractionError, match="Invalid or corrupted PDF"):
        service.inspect(BytesIO(b"%PDF-1.7\nthis is not a valid pdf body"))


def test_encrypted_pdf_is_rejected(make_pdf):
    service = PDFExtractionService()
    pdf = make_pdf(["Secret resume"], password="secret")

    with pytest.raises(PDFExtractionError, match="Encrypted PDFs are not supported"):
        service.inspect(BytesIO(pdf))


def test_page_limit_is_enforced_before_extraction(make_pdf):
    service = PDFExtractionService(max_pages=2)
    pdf = make_pdf(["One", "Two", "Three"])

    with pytest.raises(
        PDFExtractionError,
        match="PDF exceeds the maximum allowed page count of 2",
    ):
        service.inspect(BytesIO(pdf))
    with pytest.raises(
        PDFExtractionError,
        match="PDF exceeds the maximum allowed page count of 2",
    ):
        service.extract(BytesIO(pdf))


def test_extracted_text_length_limit_is_enforced(make_pdf):
    service = PDFExtractionService(max_extracted_text_chars=5)
    pdf = make_pdf(["More than five characters"])

    with pytest.raises(
        PDFExtractionError,
        match="Extracted text exceeds the maximum allowed length",
    ):
        service.extract(BytesIO(pdf))


def test_invalid_limits_are_rejected():
    with pytest.raises(ValueError):
        PDFExtractionService(max_pages=0)
    with pytest.raises(ValueError):
        PDFExtractionService(max_extracted_text_chars=0)
    with pytest.raises(ValueError):
        PDFExtractionService(max_file_size_bytes=0)
    with pytest.raises(ValueError):
        PDFExtractionService(max_decompressed_bytes=0)
    with pytest.raises(ValueError):
        PDFExtractionService(max_extraction_seconds=0)


def test_oversized_pdf_bytes_rejected_before_parsing(make_pdf):
    pdf = make_pdf(["Normal text"])
    service = PDFExtractionService(max_file_size_bytes=len(pdf) - 1)

    with pytest.raises(PDFExtractionError, match="maximum allowed file size"):
        service.inspect(BytesIO(pdf))
    with pytest.raises(PDFExtractionError, match="maximum allowed file size"):
        service.extract(BytesIO(pdf))


def test_pypdf_decompression_ceiling_is_tightened():
    from pypdf import get_configuration

    from app.services.pdf_extraction_service import _scoped_pypdf_limits

    baseline = get_configuration().zlib_maximum_output_length
    with _scoped_pypdf_limits(16 * 1024 * 1024):
        cfg = get_configuration()
        assert cfg.zlib_maximum_output_length <= 16 * 1024 * 1024
        assert cfg.lzw_maximum_output_length <= 16 * 1024 * 1024
        assert cfg.brotli_maximum_output_length <= 16 * 1024 * 1024
    # Previous configuration is restored cleanly on exit.
    assert get_configuration().zlib_maximum_output_length == baseline


def test_declared_content_stream_length_is_enforced(make_pdf):
    pdf = make_pdf(["Some resume content"])
    service = PDFExtractionService(max_decompressed_bytes=4)

    with pytest.raises(PDFExtractionError, match="content stream exceeds"):
        service.extract(BytesIO(pdf))


def test_extraction_timeout_is_enforced(make_pdf, monkeypatch):
    import app.services.pdf_extraction_service as mod

    ticks = iter([0.0, 5.0])
    monkeypatch.setattr(mod.time, "monotonic", lambda: next(ticks))
    service = PDFExtractionService(max_extraction_seconds=1.0)
    pdf = make_pdf(["Page one"])

    with pytest.raises(PDFExtractionError, match="maximum allowed time"):
        service.extract(BytesIO(pdf))
