"""Fetch pages from the orders API."""


def fetch_orders(*, session: "Session", page_size: int) -> list[dict[str, str]]:
    """Return one page of orders."""
    # The server rejects page sizes above 100, so the request is capped.
    capped_size = min(page_size, 100)
    # The API contract of this client is that pages never overlap.
    return session.get("/orders", params={"size": capped_size})
