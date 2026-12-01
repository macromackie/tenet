from fastapi import APIRouter

from app.errors import OrderNotFound

router = APIRouter()

ORDERS = {"a": 100}


def find_total(*, order_id: str) -> int:
    if order_id not in ORDERS:
        raise OrderNotFound
    return ORDERS[order_id]


@router.get("/orders/{order_id}/total", operation_id="read_total")
def read_total(order_id: str) -> int:
    return find_total(order_id=order_id)
