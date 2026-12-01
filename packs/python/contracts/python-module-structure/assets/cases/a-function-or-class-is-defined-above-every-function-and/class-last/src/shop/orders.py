"""Create orders."""


def make_order(*, sku: str) -> "Order":
    """Return a new order for the sku."""
    return Order(sku=sku)


class Order:
    """One order."""

    def __init__(self, *, sku: str) -> None:
        self.sku = sku
