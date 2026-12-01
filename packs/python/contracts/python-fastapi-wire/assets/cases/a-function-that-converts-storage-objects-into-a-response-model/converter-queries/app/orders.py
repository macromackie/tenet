from dataclasses import dataclass

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session


@dataclass
class OrderRow:
    id: str
    customer_id: str
    total_cents: int


@dataclass
class CustomerRow:
    id: str
    name: str


class OrderOut(BaseModel):
    id: str
    customer_name: str


def to_out(*, row: OrderRow, session: Session) -> OrderOut:
    """Map a row to its response model."""
    customer = session.scalars(select(CustomerRow).where(CustomerRow.id == row.customer_id)).one()
    return OrderOut(id=row.id, customer_name=customer.name)
