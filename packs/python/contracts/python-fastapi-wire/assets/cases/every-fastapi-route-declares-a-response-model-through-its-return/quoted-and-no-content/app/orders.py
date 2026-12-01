import functools

from fastapi import APIRouter, status

from app.models import OrderOut

router = APIRouter()


@functools.cache
def default_total() -> int:
    return 100


@router.get("/orders/{order_id}", operation_id="read_order")
async def read_order(order_id: str) -> "OrderOut":
    return OrderOut(id=order_id, total_cents=default_total())


@router.get(
    "/orders",
    operation_id="list_orders",
)
def list_orders() -> list[OrderOut]:
    return [OrderOut(id="a", total_cents=default_total())]


@router.delete("/orders/{order_id}", status_code=status.HTTP_204_NO_CONTENT, operation_id="delete_order")
def delete_order(order_id: str):
    return None


def smoke(*, client) -> int:
    return client.get("/orders").status_code
