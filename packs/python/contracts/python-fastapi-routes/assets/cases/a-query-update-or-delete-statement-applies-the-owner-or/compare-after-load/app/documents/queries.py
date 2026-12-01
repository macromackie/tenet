from sqlalchemy.orm import Session

from app.documents.models import Document


def find_document(*, session: Session, document_id: int, user_id: int) -> Document | None:
    """The document if the user owns it."""
    document = session.get(Document, document_id)
    if document is None or document.owner_id != user_id:
        return None
    return document
