from fastapi import FastAPI
from fastapi.responses import JSONResponse

from app.models import NewOrder, OrderOut

app = FastAPI()


@app.post(
    "/orders",
    status_code=201,
    response_class=JSONResponse,
    operation_id="create_order",
)
async def create_order(body: NewOrder):
    return OrderOut(id="new", total_cents=body.total_cents)
