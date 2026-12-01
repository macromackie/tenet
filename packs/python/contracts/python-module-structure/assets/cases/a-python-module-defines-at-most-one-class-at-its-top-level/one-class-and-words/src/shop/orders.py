"""Orders: the class below is the only class here."""

KIND = "class Invoice"


def class_name(*, order: "Order") -> str:
    """Return the name of the class of an order."""
    return type(order).__name__


# class Quote would live in its own module.
class Order:
    """One order."""

    def __init__(self, *, sku: str) -> None:
        self.sku = sku
