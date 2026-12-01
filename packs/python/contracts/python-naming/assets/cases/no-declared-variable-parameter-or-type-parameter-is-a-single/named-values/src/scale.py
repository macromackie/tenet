"""Scale values."""


def scale_all(*, rows: list[float], factor: float) -> list[float]:
    """Return the rows times the factor."""
    scaled = []
    for row in rows:
        scaled.append(row * factor)

    for _ in range(2):
        scaled.append(0.0)

    return scaled


class Box[Item]:
    """A box that holds one item."""

    def __init__(self, *, item: Item) -> None:
        """Store the item."""
        self.item = item
