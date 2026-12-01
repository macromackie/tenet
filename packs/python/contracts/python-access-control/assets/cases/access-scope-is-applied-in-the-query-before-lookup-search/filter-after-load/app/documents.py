from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import Document

PAGE_SIZE = 20


def list_documents(*, session: Session, user_id: str, page: int) -> tuple[list[Document], int]:
    """One page of the user's documents, and how many there are."""
    everything = session.scalars(select(Document).order_by(Document.id)).all()
    mine = [document for document in everything if document.owner_id == user_id]
    return mine[page * PAGE_SIZE : (page + 1) * PAGE_SIZE], len(mine)
