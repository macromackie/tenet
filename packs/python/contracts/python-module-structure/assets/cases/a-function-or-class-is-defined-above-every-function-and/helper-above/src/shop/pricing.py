"""Price a basket."""

PERCENT = 100


def apply_discount(*, total: int, percent: int) -> int:
    """Return the total after the discount."""
    return total - total * percent // PERCENT


def price_basket(*, prices: list[int], percent: int) -> int:
    """Return the discounted price of the basket."""
    return apply_discount(total=sum(prices), percent=percent)
