"""The shop API."""

from fastapi import HTTPException


def find_order(*, orders: dict[str, str], order_id: str) -> str:
    """Return the order or fail with a not-found response."""
    if order_id not in orders:
        raise HTTPException(status_code=404, detail="no such order")
    return orders[order_id]
