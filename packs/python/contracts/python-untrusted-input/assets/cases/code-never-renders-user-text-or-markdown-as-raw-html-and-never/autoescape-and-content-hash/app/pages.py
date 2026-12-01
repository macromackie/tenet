"""Pages and uploads."""

import hashlib
from pathlib import Path

from fastapi import UploadFile
from jinja2 import Environment

UPLOADS = Path("uploads")
env = Environment(autoescape=True)
COMMENT = env.from_string("<p>{{ comment }}</p>")


def comment_page(*, comment: str) -> str:
    """Show a comment written by a user."""
    return COMMENT.render(comment=comment)


async def save_upload(*, upload: UploadFile, record: dict[str, str]) -> str:
    """Store an upload under the hash of its bytes."""
    data = await upload.read()
    key = hashlib.sha256(data).hexdigest()
    (UPLOADS / key).write_bytes(data)
    record["display_name"] = upload.filename
    return key
