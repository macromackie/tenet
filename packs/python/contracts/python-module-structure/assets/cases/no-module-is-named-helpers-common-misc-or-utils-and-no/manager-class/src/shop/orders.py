"""Orders."""


class Manager:
    """Keeps the orders."""

    def __init__(self) -> None:
        self.orders: list[str] = []
