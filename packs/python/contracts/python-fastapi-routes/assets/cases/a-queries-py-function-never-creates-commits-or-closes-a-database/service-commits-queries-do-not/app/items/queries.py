from sqlalchemy.orm import Session

from app.items.models import Item


def commit_message(*, item: Item) -> str:
    """The audit text of an item change."""
    return f"item {item.id} changed"


def rename_item(*, session: Session, item: Item, name: str, export_file) -> Item:
    """Rename an item and note it in the export file."""
    item.name = name
    session.flush()
    session.refresh(item)
    export_file.write(commit_message(item=item))
    export_file.close()
    return item
