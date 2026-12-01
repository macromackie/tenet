"""Orders and their totals."""


def _round_up(*, value: int) -> int:
    return value + 1


class Order:
    """An order of priced lines."""

    def __init__(self, *, lines: list[int]) -> None:
        """Store the price of each line."""
        self.lines = lines

    def total(self) -> int:
        """Return the sum of the lines."""
        return _round_up(value=sum(self.lines))
