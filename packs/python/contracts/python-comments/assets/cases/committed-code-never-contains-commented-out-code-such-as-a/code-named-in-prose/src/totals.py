"""Order totals."""


def total(*, prices: list[int]) -> int:
    """Return the sum of the prices, as in total(prices=[1, 2]) giving 3."""
    # Call `sum` once, since a loop would add nothing here.
    amount = 0
    for price in prices:
        amount += price

    return amount
