from pydantic import BaseModel


class ItemOut(BaseModel):
    """An item on the wire."""

    id: int
    name: str
