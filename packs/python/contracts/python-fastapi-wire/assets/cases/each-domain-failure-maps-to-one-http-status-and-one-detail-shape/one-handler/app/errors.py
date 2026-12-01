from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse


class OrderNotFound(Exception):
    """No order has this id."""


def register(*, app: FastAPI) -> None:
    @app.exception_handler(OrderNotFound)
    async def order_not_found(request: Request, error: OrderNotFound) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": {"code": "order_not_found"}})
