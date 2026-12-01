from dataclasses import dataclass

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter()


@dataclass
class OrderRow:
    id: str
    total_cents: int
    internal_note: str


class OrderOut(BaseModel):
    id: str
    total_cents: int


ROWS = {"a": OrderRow(id="a", total_cents=100, internal_note="call back")}


@router.get("/orders/{order_id}", operation_id="read_order")
def read_order(order_id: str) -> OrderOut:
    row = ROWS[order_id]
    return OrderOut(id=row.id, total_cents=row.total_cents)
