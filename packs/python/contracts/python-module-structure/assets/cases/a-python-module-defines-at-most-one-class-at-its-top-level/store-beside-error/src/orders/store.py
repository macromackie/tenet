"""The errors of the order store."""


class OrderMissing(Exception):
    """No order has the requested id."""


class OrderStore:
    """Orders kept in memory."""

    def __init__(self) -> None:
        """Start with no orders."""
        self.orders: dict[str, int] = {}
