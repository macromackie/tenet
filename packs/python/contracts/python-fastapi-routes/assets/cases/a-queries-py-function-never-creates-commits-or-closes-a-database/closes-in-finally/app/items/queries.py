from sqlalchemy.orm import Session

from app.items.models import Item


def find_item(*, db: Session, item_id: int) -> Item | None:
    """One item by id."""
    try:
        return db.get(Item, item_id)
    finally:
        db.close()
