from sqlalchemy.ext.asyncio import AsyncSession

from app.items.models import Item


async def add_item(*, session: AsyncSession, name: str) -> Item:
    """Add an item."""
    item = Item(name=name)
    session.add(item)
    await session.commit()
    return item
