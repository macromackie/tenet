"""Serving of uploaded files."""

from fastapi import Response

PASSIVE = ("image/png", "image/jpeg")


def disposition(*, media_type: str, name: str) -> str:
    """Name how the browser should treat a file."""
    if media_type in PASSIVE:
        return "inline"
    return f'attachment; filename="{name}"'


def serve(*, data: bytes, media_type: str, name: str) -> Response:
    """Return a stored file."""
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": disposition(media_type=media_type, name=name), "X-Content-Type-Options": "nosniff"},
    )
