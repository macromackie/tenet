from sqlalchemy import select
from sqlalchemy.orm import Session

from app.documents.models import Document


class Forbidden(Exception):
    """The caller does not own the row."""


def delete_document(*, session: Session, document_id: int, user_id: int) -> None:
    """Remove a document of the user."""
    document = session.scalar(select(Document).where(Document.id == document_id))
    if document is not None and document.owner_id != user_id:
        raise Forbidden
    if document is not None:
        session.delete(document)
