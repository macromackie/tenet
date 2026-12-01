"""Uploads of the site."""

from pathlib import Path

from fastapi import UploadFile

UPLOADS = Path("uploads")


async def save_upload(*, upload: UploadFile) -> Path:
    """Store an upload under its own name."""
    target = UPLOADS / upload.filename
    target.write_bytes(await upload.read())
    return target
