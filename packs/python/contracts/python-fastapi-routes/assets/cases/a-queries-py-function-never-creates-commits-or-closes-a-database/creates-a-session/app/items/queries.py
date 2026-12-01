from sqlalchemy.orm import Session

from app.db import engine
from app.items.models import Item


def count_items() -> int:
    """How many items exist."""
    with Session(engine) as session:
        return session.query(Item).count()
