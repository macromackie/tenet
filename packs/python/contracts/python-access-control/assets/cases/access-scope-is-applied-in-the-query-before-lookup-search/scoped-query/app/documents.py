from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import Document

PAGE_SIZE = 20


def list_documents(*, session: Session, user_id: str, page: int) -> tuple[list[Document], int]:
    """One page of the user's documents, and how many there are."""
    scoped = select(Document).where(Document.owner_id == user_id)
    rows = session.scalars(scoped.order_by(Document.id).limit(PAGE_SIZE).offset(page * PAGE_SIZE)).all()
    total = session.scalar(select(func.count()).select_from(scoped.subquery()))
    return list(rows), total or 0
