"""Serving of uploaded files."""

from fastapi import Response

SIGNATURES = {
    b"\x89PNG\r\n\x1a\n": "image/png",
    b"\xff\xd8\xff": "image/jpeg",
}


def serve(*, name: str, data: bytes) -> Response:
    """Return an uploaded file; the name is only shown to the user."""
    for prefix, media_type in SIGNATURES.items():
        if data.startswith(prefix):
            return Response(content=data, media_type=media_type, headers={"X-Original-Name": name})
    return Response(content=data, media_type="application/octet-stream", headers={"X-Original-Name": name})
