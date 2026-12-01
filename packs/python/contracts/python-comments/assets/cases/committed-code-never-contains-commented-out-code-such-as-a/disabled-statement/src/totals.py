"""Order totals."""


def total(*, prices: list[int]) -> int:
    """Return the sum of the prices."""
    # discounted = [price * 9 // 10 for price in prices]
    return sum(prices)
