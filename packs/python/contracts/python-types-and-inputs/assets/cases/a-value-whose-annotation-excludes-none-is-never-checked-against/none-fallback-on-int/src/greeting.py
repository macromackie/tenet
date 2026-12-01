"""Greetings."""


class Counter:
    """A counter of greetings."""

    def __init__(self, *, count: int) -> None:
        """Store the count."""
        self.count = 0 if count is None else count
