"""Orders and invoices."""


class Order:
    """One order."""

    def __init__(self, *, sku: str) -> None:
        self.sku = sku


class Invoice:
    """One invoice."""

    def __init__(self, *, order: Order) -> None:
        self.order = order
