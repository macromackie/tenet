from dataclasses import dataclass

from fastapi import APIRouter

router = APIRouter()


@dataclass
class OrderRow:
    id: str
    total_cents: int
    internal_note: str


ROWS = {"a": OrderRow(id="a", total_cents=100, internal_note="call back")}


@router.get("/orders/{order_id}", response_model=OrderRow, operation_id="read_order")
def read_order(order_id: str) -> OrderRow:
    return ROWS[order_id]
