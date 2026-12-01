from fastapi import APIRouter

from app.errors import OrderLocked, OrderNotFound

router = APIRouter()

ORDERS = {"a": 100}


def cancel(*, order_id: str) -> None:
    if order_id not in ORDERS:
        raise OrderNotFound
    if ORDERS[order_id] > 50:
        raise OrderLocked
    del ORDERS[order_id]


@router.post("/orders/{order_id}/cancel", operation_id="cancel_order", status_code=204)
def cancel_order(order_id: str) -> None:
    cancel(order_id=order_id)
