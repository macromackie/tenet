"""Scale values."""


class Box[T]:
    """A box that holds one item."""

    def __init__(self, *, item: object) -> None:
        """Store the item."""
        self.item = item
