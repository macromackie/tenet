"""Prices of orders."""


def price_order(*, total: float) -> float:
    """Return the total rounded to cents."""
    return round(total, 2)
