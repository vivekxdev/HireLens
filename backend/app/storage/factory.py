from __future__ import annotations

from app.core.config import Settings, get_settings
from app.storage.base import StorageBackend
from app.storage.local_storage import LocalFileStorage


def create_storage(settings: Settings) -> StorageBackend:
    if settings.storage_backend == "local":
        return LocalFileStorage(settings.upload_dir)
    raise ValueError(f"Unsupported storage backend: {settings.storage_backend}")


def get_storage() -> StorageBackend:
    return create_storage(get_settings())
