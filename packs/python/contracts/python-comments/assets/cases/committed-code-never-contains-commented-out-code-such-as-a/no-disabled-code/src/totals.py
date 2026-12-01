"""Order totals."""


def total(*, prices: list[int]) -> int:
    """Return the sum of the prices."""
    # Prices are cents, so the sum needs no rounding.
    return sum(prices)
