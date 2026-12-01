import sqlalchemy as sa
from fastapi import APIRouter

from app.items.models import Item

router = APIRouter()


@router.get("/cheap")
def cheap_items() -> list[int]:
    """Ids of cheap items."""
    statement = sa.select(Item.id).where(Item.cents < 100)
    return [row.id for row in run(statement)]
