"""User reads."""


async def fetch_orders(*, orders: list[int]) -> list[int]:
    """Return the orders."""
    return list(orders)
