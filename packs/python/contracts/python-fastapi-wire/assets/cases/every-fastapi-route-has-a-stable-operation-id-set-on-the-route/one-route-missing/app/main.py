from fastapi import FastAPI

from app.models import OrderOut

app = FastAPI()


@app.get("/orders/{order_id}", operation_id="read_order")
def read_order(order_id: str) -> OrderOut:
    return OrderOut(id=order_id, total_cents=100)


@app.get("/orders")
def list_orders() -> list[OrderOut]:
    return []
