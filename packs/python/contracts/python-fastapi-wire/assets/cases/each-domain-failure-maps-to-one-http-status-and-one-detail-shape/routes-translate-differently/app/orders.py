from fastapi import APIRouter, HTTPException


class OrderNotFound(Exception):
    """No order has this id."""


router = APIRouter()

ORDERS = {"a": 100}


def find_total(*, order_id: str) -> int:
    if order_id not in ORDERS:
        raise OrderNotFound
    return ORDERS[order_id]


@router.get("/orders/{order_id}/total", operation_id="read_total")
def read_total(order_id: str) -> int:
    try:
        return find_total(order_id=order_id)
    except OrderNotFound:
        raise HTTPException(status_code=404, detail="order not found")


@router.get("/orders/{order_id}/receipt", operation_id="read_receipt")
def read_receipt(order_id: str) -> str:
    try:
        return f"receipt for {find_total(order_id=order_id)}"
    except OrderNotFound:
        raise HTTPException(status_code=410, detail={"code": "gone"})
