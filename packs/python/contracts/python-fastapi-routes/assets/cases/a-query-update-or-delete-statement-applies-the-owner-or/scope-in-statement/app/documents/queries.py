from sqlalchemy import select
from sqlalchemy.orm import Session

from app.documents.models import Document


def find_document(*, session: Session, document_id: int, user_id: int) -> Document | None:
    """The document if the user owns it."""
    statement = select(Document).where(Document.id == document_id, Document.owner_id == user_id)
    return session.scalar(statement)
