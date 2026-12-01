from sqlalchemy.orm import Session

from app.items import queries
from app.items.models import Item


def rename(*, session: Session, item: Item, name: str, export_file) -> Item:
    """Rename an item and keep the change."""
    renamed = queries.rename_item(session=session, item=item, name=name, export_file=export_file)
    session.commit()
    return renamed
