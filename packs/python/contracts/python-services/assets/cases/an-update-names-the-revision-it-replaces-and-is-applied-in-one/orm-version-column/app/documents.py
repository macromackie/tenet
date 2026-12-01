from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import Document


class Conflict(Exception):
    """The caller's version is out of date."""


class Missing(Exception):
    """There is no such document."""


def rewrite(*, session: Session, document_id: str, body: str, version: int) -> int:
    """Replace the body of a document read at a version; returns the new version."""
    changed = session.execute(
        update(Document).where(Document.id == document_id, Document.version == version).values(body=body, version=version + 1)
    ).rowcount
    if changed == 1:
        return version + 1
    if session.scalar(select(Document.id).where(Document.id == document_id)) is None:
        raise Missing(document_id)
    raise Conflict(document_id)
