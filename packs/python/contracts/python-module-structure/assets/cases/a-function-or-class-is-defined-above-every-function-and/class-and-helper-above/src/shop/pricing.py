"""Price a basket."""

PERCENT = 100


def cut(*, amount: int, percent: int) -> int:
    """Return the amount after the percent is taken off."""
    return amount - amount * percent // PERCENT


class Basket:
    """A list of prices."""

    def __init__(self, *, prices: list[int]) -> None:
        self.prices = prices

    def discounted(self, *, percent: int) -> int:
        """Return the discounted price of the basket."""
        return cut(amount=sum(self.prices), percent=percent)


def price_basket(*, prices: list[int], percent: int) -> int:
    """Return the discounted price of the basket."""
    return Basket(prices=prices).discounted(percent=percent)
