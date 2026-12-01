"""Quotes."""

PERCENT = 100


def quote_total(*, lines: list[tuple[int, int]], tax_percent: int) -> int:
    """Return the total of a quote."""
    net = sum(price * quantity for price, quantity in lines)
    return net + net * tax_percent // PERCENT
