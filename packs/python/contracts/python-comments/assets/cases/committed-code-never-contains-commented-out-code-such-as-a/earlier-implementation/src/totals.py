"""Order totals."""


def total(*, prices: list[int]) -> int:
    """Return the sum of the prices."""
    # running = 0
    # for price in prices:
    #     running += price
    # return running
    return sum(prices)
