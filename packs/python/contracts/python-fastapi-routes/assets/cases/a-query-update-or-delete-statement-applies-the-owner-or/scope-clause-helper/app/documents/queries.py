from sqlalchemy import ColumnElement, delete, or_, select, update
from sqlalchemy.orm import Session

from app.documents.models import Document


def visible_to(*, user_id: int) -> ColumnElement[bool]:
    """Rows the user may see."""
    return or_(Document.is_public, Document.owner_id == user_id)


def read_document(*, session: Session, document_id: int, user_id: int) -> Document | None:
    """The document if the user may see it."""
    return session.scalar(select(Document).where(Document.id == document_id, visible_to(user_id=user_id)))


def rename_document(*, session: Session, document_id: int, user_id: int, title: str) -> bool:
    """Rename a document the user owns; false when no such row exists."""
    result = session.execute(update(Document).where(Document.id == document_id, Document.owner_id == user_id).values(title=title))
    return result.rowcount == 1


def delete_document(*, session: Session, document_id: int, user_id: int) -> bool:
    """Remove a document the user owns; false when no such row exists."""
    result = session.execute(delete(Document).where(Document.id == document_id, Document.owner_id == user_id))
    return result.rowcount == 1
