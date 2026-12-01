from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.db import Document

PAGE_SIZE = 20


def scope_to_owner(*, statement: Select, user_id: str) -> Select:
    """Limit a statement over documents to one owner."""
    return statement.where(Document.owner_id == user_id)


def list_documents(*, session: Session, user_id: str, page: int) -> tuple[list[Document], int]:
    """One page of the user's documents, and how many there are."""
    page_statement = scope_to_owner(statement=select(Document), user_id=user_id)
    count_statement = scope_to_owner(statement=select(func.count(Document.id)), user_id=user_id)
    rows = session.scalars(page_statement.order_by(Document.id).limit(PAGE_SIZE).offset(page * PAGE_SIZE)).all()
    return list(rows), session.scalar(count_statement) or 0
