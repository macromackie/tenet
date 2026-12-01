"""Build a report."""


class Report:
    """A report of rows."""

    def __init__(self, *, rows: list[int]) -> None:
        """Store the rows."""
        self.rows = rows

    def summary(self) -> list[int]:
        """Return the rows in order."""
        return sorted(self.rows)
