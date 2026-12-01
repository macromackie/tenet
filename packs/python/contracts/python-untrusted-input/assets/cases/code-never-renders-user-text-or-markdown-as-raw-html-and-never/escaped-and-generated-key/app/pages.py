"""Pages and uploads."""

import html
import uuid
from pathlib import Path

from fastapi import UploadFile
from fastapi.responses import HTMLResponse

UPLOADS = Path("uploads")


def comment_page(*, comment: str) -> HTMLResponse:
    """Show a comment written by a user."""
    return HTMLResponse(f"<p>{html.escape(comment)}</p>")


async def save_upload(*, upload: UploadFile) -> str:
    """Store an upload and return its key."""
    key = uuid.uuid4().hex
    (UPLOADS / key).write_bytes(await upload.read())
    return key
