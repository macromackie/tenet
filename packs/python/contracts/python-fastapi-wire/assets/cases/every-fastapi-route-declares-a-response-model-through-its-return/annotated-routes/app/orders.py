from fastapi import APIRouter

from app.models import NewOrder, OrderOut

router = APIRouter()


@router.get("/orders/{order_id}", operation_id="read_order")
def read_order(order_id: str) -> OrderOut:
    return OrderOut(id=order_id, total_cents=100)


@router.post("/orders", response_model=OrderOut, status_code=201, operation_id="create_order")
def create_order(body: NewOrder):
    return OrderOut(id="new", total_cents=body.total_cents)


@router.delete("/orders/{order_id}", status_code=204, operation_id="delete_order")
def delete_order(order_id: str) -> None:
    return None
