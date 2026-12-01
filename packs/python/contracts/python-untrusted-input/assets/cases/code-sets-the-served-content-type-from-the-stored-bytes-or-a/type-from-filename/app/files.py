"""Serving of uploaded files."""

import mimetypes

from fastapi import Response


def serve(*, name: str, data: bytes) -> Response:
    """Return an uploaded file."""
    media_type = mimetypes.guess_type(name)[0] or "application/octet-stream"
    return Response(content=data, media_type=media_type)
