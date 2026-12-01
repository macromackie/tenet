from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse


class DomainError(Exception):
    """Base of the failures the services raise."""


class OrderNotFound(DomainError):
    """No order has this id."""


class OrderLocked(DomainError):
    """The order cannot change now."""


STATUS = {OrderNotFound: 404, OrderLocked: 409}


def register(*, app: FastAPI) -> None:
    @app.exception_handler(DomainError)
    async def domain_error(request: Request, error: DomainError) -> JSONResponse:
        return JSONResponse(status_code=STATUS[type(error)], content={"detail": {"code": type(error).__name__}})
