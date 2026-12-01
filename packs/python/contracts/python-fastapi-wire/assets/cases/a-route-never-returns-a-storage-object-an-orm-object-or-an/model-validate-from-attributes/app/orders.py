from dataclasses import dataclass

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

router = APIRouter()


@dataclass
class OrderRow:
    id: str
    total_cents: int
    internal_note: str


class OrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    total_cents: int


ROWS = {"a": OrderRow(id="a", total_cents=100, internal_note="call back")}


@router.get("/orders/{order_id}", operation_id="read_order")
def read_order(order_id: str) -> OrderOut:
    return OrderOut.model_validate(ROWS[order_id])
