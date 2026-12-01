"""Serving of uploaded files."""

from dataclasses import dataclass

from fastapi import Response, UploadFile


@dataclass
class Stored:
    """An uploaded file as stored."""

    data: bytes
    media_type: str


async def store(*, upload: UploadFile) -> Stored:
    """Keep the bytes and the type the client declared."""
    return Stored(data=await upload.read(), media_type=upload.content_type)


def serve(*, stored: Stored) -> Response:
    """Return a stored file."""
    return Response(content=stored.data, media_type=stored.media_type)
