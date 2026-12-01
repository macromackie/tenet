"""Serving of uploaded files."""

from fastapi import Response

INLINE_TYPES = frozenset({"image/png", "image/jpeg", "image/svg+xml"})


def serve(*, data: bytes, media_type: str, name: str) -> Response:
    """Return a stored file."""
    if media_type in INLINE_TYPES:
        return Response(content=data, media_type=media_type)
    return Response(
        content=data,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{name}"', "X-Content-Type-Options": "nosniff"},
    )
