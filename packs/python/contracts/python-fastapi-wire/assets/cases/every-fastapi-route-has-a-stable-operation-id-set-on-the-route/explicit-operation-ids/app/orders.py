from fastapi import APIRouter

from app.models import OrderOut

router = APIRouter()


@router.get("/orders/{order_id}", operation_id="read_order")
def read_order(order_id: str) -> OrderOut:
    return OrderOut(id=order_id, total_cents=100)


@router.get("/orders", operation_id="list_orders")
def list_orders() -> list[OrderOut]:
    return []
