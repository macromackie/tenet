class Cart:
    """A shopping cart."""

    def __init__(self) -> None:
        self._lines: list[tuple[str, int]] = []

    def add(self, *, sku: str, cents: int) -> None:
        """Add one line."""
        self._lines.append((sku, cents))

    def total_cents(self) -> int:
        """The sum of the lines."""
        return sum(cents for _sku, cents in self._lines)
