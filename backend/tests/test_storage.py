from __future__ import annotations

import uuid
from io import BytesIO
from pathlib import Path

import pytest

from app.core.config import Settings
from app.storage import (
    LocalFileStorage,
    StorageError,
    StorageFileNotFoundError,
    StorageKeyError,
    create_storage,
    generate_storage_key,
)


def test_generate_storage_key_is_org_scoped_and_unique():
    org_id = uuid.uuid4()
    first = generate_storage_key(org_id)
    second = generate_storage_key(org_id)

    assert first.startswith(f"resumes/{org_id}/")
    assert first.endswith(".pdf")
    assert first != second
    assert ".." not in first


def test_local_storage_save_open_exists_delete(tmp_path: Path):
    storage = LocalFileStorage(tmp_path)
    key = generate_storage_key(uuid.uuid4())

    assert storage.exists(key) is False
    storage.save(BytesIO(b"%PDF-1.7 sample"), key)

    assert storage.exists(key) is True
    with storage.open(key) as handle:
        assert handle.read() == b"%PDF-1.7 sample"
    assert (tmp_path / key).is_file()

    storage.delete(key)
    assert storage.exists(key) is False
    storage.delete(key)


def test_local_storage_open_missing_raises(tmp_path: Path):
    storage = LocalFileStorage(tmp_path)

    with pytest.raises(StorageFileNotFoundError):
        with storage.open("resumes/missing.pdf"):
            pass


@pytest.mark.parametrize(
    "key",
    [
        "",
        "../outside.pdf",
        "resumes/../../outside.pdf",
        "/etc/passwd",
        "resumes//file.pdf",
        "resumes/./file.pdf",
        "resumes\\file.pdf",
        "C:/temp/file.pdf",
        "resumes/\x00/file.pdf",
    ],
)
def test_local_storage_rejects_unsafe_keys(tmp_path: Path, key: str):
    storage = LocalFileStorage(tmp_path)

    with pytest.raises(StorageKeyError):
        storage.save(BytesIO(b"data"), key)


def test_local_storage_failed_save_cleans_temp_file(tmp_path: Path):
    storage = LocalFileStorage(tmp_path)

    class FailingSource:
        def read(self, _size: int = -1) -> bytes:
            raise OSError("disk read failed")

    with pytest.raises(StorageError):
        storage.save(FailingSource(), "resumes/org/file.pdf")  # type: ignore[arg-type]

    assert [path for path in tmp_path.rglob("*") if path.is_file()] == []


def test_local_storage_overwrites_only_target(tmp_path: Path):
    storage = LocalFileStorage(tmp_path)
    key = "resumes/org/file.pdf"
    other_key = "resumes/org/other.pdf"

    storage.save(BytesIO(b"first"), key)
    storage.save(BytesIO(b"second"), other_key)
    storage.save(BytesIO(b"replacement"), key)

    with storage.open(key) as handle:
        assert handle.read() == b"replacement"
    with storage.open(other_key) as handle:
        assert handle.read() == b"second"
    assert [path for path in tmp_path.rglob(".upload-*")] == []


def test_create_storage_supports_local_and_rejects_unknown(tmp_path: Path):
    settings = Settings(
        jwt_secret="test-only-jwt-secret-0123456789abcdef",
        upload_dir=tmp_path / "uploads",
        storage_backend="local",
    )
    storage = create_storage(settings)
    assert isinstance(storage, LocalFileStorage)
    assert storage.root == tmp_path / "uploads"

    unsupported = settings.model_copy(update={"storage_backend": "s3"})
    with pytest.raises(ValueError, match="Unsupported storage backend"):
        create_storage(unsupported)
