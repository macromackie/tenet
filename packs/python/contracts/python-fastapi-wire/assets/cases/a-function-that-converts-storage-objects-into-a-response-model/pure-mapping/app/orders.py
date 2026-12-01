from dataclasses import dataclass

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session


@dataclass
class OrderRow:
    id: str
    customer_id: str
    total_cents: int


class OrderOut(BaseModel):
    id: str
    total_cents: int


def to_out(*, row: OrderRow) -> OrderOut:
    """Map a row to its response model."""
    return OrderOut(id=row.id, total_cents=row.total_cents)


def list_orders(*, session: Session, customer_id: str) -> list[OrderOut]:
    """Load the orders of a customer and map them."""
    rows = session.scalars(select(OrderRow).where(OrderRow.customer_id == customer_id))
    return [to_out(row=row) for row in rows]
