from pydantic import BaseModel

from app.items.schemas import ItemOut


class OrderOut(BaseModel):
    """An order on the wire."""

    id: int
    items: list[ItemOut]
