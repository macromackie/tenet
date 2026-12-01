"""Orders and their totals."""


class Order:
    """An order of priced lines."""

    def __init__(self, *, lines: list[int]) -> None:
        self.lines = lines
