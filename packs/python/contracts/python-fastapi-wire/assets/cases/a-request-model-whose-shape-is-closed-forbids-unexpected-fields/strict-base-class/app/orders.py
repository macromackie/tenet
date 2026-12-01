from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict

router = APIRouter()


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NewOrder(StrictModel):
    sku: str
    quantity: int


class OrderOut(BaseModel):
    id: str


@router.post("/orders", operation_id="create_order")
def create_order(body: NewOrder) -> OrderOut:
    return OrderOut(id=f"{body.sku}-{body.quantity}")
