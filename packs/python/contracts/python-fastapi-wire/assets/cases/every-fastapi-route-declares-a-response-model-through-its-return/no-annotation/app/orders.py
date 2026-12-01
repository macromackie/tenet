from fastapi import APIRouter

from app.models import OrderOut

router = APIRouter()


@router.get("/orders/{order_id}", operation_id="read_order")
def read_order(order_id: str):
    return OrderOut(id=order_id, total_cents=100)
