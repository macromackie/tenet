"""Build a report."""

class Report:
    """A report of rows."""

    def __init__(self, *, rows: list[int]) -> None:
        """Store the rows."""
        self._rows = rows

    @property
    def rows(self) -> list[int]:
        """Return the rows."""
        return self._rows

    def __len__(self) -> int:
        return len(self._rows)


def _sort_rows(*, rows: list[int]) -> list[int]:
    return sorted(rows)


def build_report(*, rows: list[int]) -> list[int]:
    """Return the rows in order."""
    return _sort_rows(rows=rows)
