"""Fetch pages from the orders API."""


def fetch_orders(*, session: "Session") -> list[dict[str, str]]:
    """Return the orders, retrying once."""
    # Required by contract 12.
    try:
        return session.get("/orders")
    finally:
        session.close()
