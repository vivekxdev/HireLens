from __future__ import annotations

import uuid
from abc import ABC, abstractmethod
from contextlib import AbstractContextManager
from typing import BinaryIO


class StorageError(Exception):
    pass


class StorageKeyError(StorageError):
    pass


class StorageFileNotFoundError(StorageError):
    pass


def generate_storage_key(org_id: uuid.UUID) -> str:
    return f"resumes/{org_id}/{uuid.uuid4().hex}.pdf"


class StorageBackend(ABC):
    @abstractmethod
    def save(self, source: BinaryIO, key: str) -> None:
        """Persist bytes from source under a validated server-generated key."""

    @abstractmethod
    def open(self, key: str) -> AbstractContextManager[BinaryIO]:
        """Open a stored object for binary reading."""

    @abstractmethod
    def delete(self, key: str) -> None:
        """Delete a stored object if it exists."""

    @abstractmethod
    def exists(self, key: str) -> bool:
        """Return whether an object exists under key."""
