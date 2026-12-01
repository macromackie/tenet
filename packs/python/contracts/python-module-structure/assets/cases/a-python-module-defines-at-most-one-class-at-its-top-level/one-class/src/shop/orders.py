"""Orders."""

from typing import Protocol


class Order:
    """One order."""

    class Line:
        """One line of an order."""

        def __init__(self, *, sku: str) -> None:
            self.sku = sku

    class Priced(Protocol):
        """Anything with a price."""

        price: int

    def __init__(self, *, lines: list["Order.Line"]) -> None:
        self.lines = lines
