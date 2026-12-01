from dataclasses import dataclass

from fastapi import APIRouter

router = APIRouter()


@dataclass
class OrderRow:
    id: str
    total_cents: int
    internal_note: str


ROWS = {"a": OrderRow(id="a", total_cents=100, internal_note="call back")}


@router.get("/orders/{order_id}", operation_id="read_order")
def read_order(order_id: str) -> dict:
    row = ROWS[order_id]
    return {"id": row.id, "total": row.total_cents}
