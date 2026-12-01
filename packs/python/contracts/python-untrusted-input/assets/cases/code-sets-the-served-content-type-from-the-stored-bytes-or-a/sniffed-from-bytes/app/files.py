"""Serving of uploaded files."""

import magic
from fastapi import Response


def serve(*, data: bytes) -> Response:
    """Return an uploaded file with the type its bytes show."""
    return Response(content=data, media_type=magic.from_buffer(data, mime=True))
