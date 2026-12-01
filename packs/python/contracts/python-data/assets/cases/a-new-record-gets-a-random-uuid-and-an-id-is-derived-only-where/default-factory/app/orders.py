from uuid import NAMESPACE_URL, UUID, uuid4 as fresh_id, uuid5

from pydantic import BaseModel, Field


class Order(BaseModel):
    """An order record."""

    id: UUID = Field(default_factory=fresh_id)
    label: str


def import_order(*, source_url: str, label: str) -> Order:
    """Rebuild an order from its source record; a retry gives the same id."""
    return Order(id=uuid5(NAMESPACE_URL, source_url), label=label)
