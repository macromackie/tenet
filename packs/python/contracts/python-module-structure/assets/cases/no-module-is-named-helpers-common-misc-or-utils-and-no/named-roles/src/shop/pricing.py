"""Pricing."""

DEFAULT_CURRENCY = "EUR"


class Basket:
    """A list of prices."""

    def __init__(self, *, prices: list[int]) -> None:
        self.prices = prices


def basket_total(*, basket: Basket) -> int:
    """Return the sum of the prices."""
    return sum(basket.prices)
