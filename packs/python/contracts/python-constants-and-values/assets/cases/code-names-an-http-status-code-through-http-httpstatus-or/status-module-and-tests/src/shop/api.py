"""The shop API."""

from fastapi import HTTPException
from fastapi import status as http


def find_order(*, orders: dict[str, str], order_id: str) -> str:
    """Return the order or fail with a 404 response, as in the label "status_code=404"."""
    if order_id not in orders:
        raise HTTPException(status_code=http.HTTP_404_NOT_FOUND, detail="status 404")
    return orders[order_id]
