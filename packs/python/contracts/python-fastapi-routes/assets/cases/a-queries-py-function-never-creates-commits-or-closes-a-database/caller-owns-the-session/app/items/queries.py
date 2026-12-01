from sqlalchemy.orm import Session

from app.items.models import Item


def add_item(*, session: Session, name: str) -> Item:
    """Add an item and give it an id."""
    item = Item(name=name)
    session.add(item)
    session.flush()
    return item
