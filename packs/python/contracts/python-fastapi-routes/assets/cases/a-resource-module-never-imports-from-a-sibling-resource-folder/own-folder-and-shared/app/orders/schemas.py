from pydantic import BaseModel

from app.shared.money import Money


class OrderOut(BaseModel):
    """An order on the wire."""

    id: int
    total: Money
