from fastapi import APIRouter, HTTPException


class OrderLocked(Exception):
    """The order cannot change now."""


router = APIRouter()

ORDERS = {"a": 100}


def cancel(*, order_id: str) -> None:
    if order_id not in ORDERS:
        raise HTTPException(status_code=404, detail="order not found")
    if ORDERS[order_id] > 50:
        raise OrderLocked
    del ORDERS[order_id]


@router.post("/orders/{order_id}/cancel", operation_id="cancel_order", status_code=204)
def cancel_order(order_id: str) -> None:
    try:
        cancel(order_id=order_id)
    except OrderLocked:
        raise HTTPException(status_code=409, detail={"code": "order_locked"})
