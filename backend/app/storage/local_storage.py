from __future__ import annotations

import os
import shutil
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path, PurePosixPath
from typing import BinaryIO

from app.storage.base import (
    StorageBackend,
    StorageError,
    StorageFileNotFoundError,
    StorageKeyError,
)

_COPY_CHUNK_SIZE = 1024 * 1024


class LocalFileStorage(StorageBackend):
    def __init__(self, root: Path) -> None:
        self._root = Path(root)
        self._root.mkdir(parents=True, exist_ok=True)

    @property
    def root(self) -> Path:
        return self._root

    def _resolve(self, key: str) -> Path:
        if not isinstance(key, str) or not key or "\x00" in key or "\\" in key:
            raise StorageKeyError("Invalid storage key")
        segments = key.split("/")
        if any(segment in {"", ".", ".."} or ":" in segment for segment in segments):
            raise StorageKeyError("Invalid storage key")
        pure = PurePosixPath(key)
        if pure.is_absolute():
            raise StorageKeyError("Invalid storage key")
        root = self._root.resolve()
        candidate = root.joinpath(*pure.parts).resolve()
        if not candidate.is_relative_to(root):
            raise StorageKeyError("Invalid storage key")
        return candidate

    def save(self, source: BinaryIO, key: str) -> None:
        destination = self._resolve(key)
        parent = destination.parent
        parent.mkdir(parents=True, exist_ok=True)
        temp_path: str | None = None
        try:
            fd, temp_path = tempfile.mkstemp(dir=parent, prefix=".upload-")
            with os.fdopen(fd, "wb") as temp_file:
                shutil.copyfileobj(source, temp_file, length=_COPY_CHUNK_SIZE)
                temp_file.flush()
                os.fsync(temp_file.fileno())
            os.replace(temp_path, destination)
            temp_path = None
        except StorageError:
            raise
        except OSError as exc:
            raise StorageError("Could not store file") from exc
        finally:
            if temp_path is not None:
                try:
                    os.unlink(temp_path)
                except OSError:
                    pass

    @contextmanager
    def open(self, key: str) -> Iterator[BinaryIO]:
        path = self._resolve(key)
        try:
            handle = path.open("rb")
        except FileNotFoundError as exc:
            raise StorageFileNotFoundError("Stored file not found") from exc
        except OSError as exc:
            raise StorageError("Could not read stored file") from exc
        with handle:
            yield handle

    def delete(self, key: str) -> None:
        path = self._resolve(key)
        try:
            path.unlink(missing_ok=True)
        except OSError as exc:
            raise StorageError("Could not delete stored file") from exc

    def exists(self, key: str) -> bool:
        return self._resolve(key).is_file()
