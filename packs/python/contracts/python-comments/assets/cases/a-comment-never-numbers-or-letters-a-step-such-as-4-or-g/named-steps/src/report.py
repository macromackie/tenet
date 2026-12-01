"""Build the daily report."""


def load_rows() -> list[int]:
    """Return the rows of the day."""
    return [3, 1, 2]


def sort_rows(*, rows: list[int]) -> list[int]:
    """Return the rows in order."""
    return sorted(rows)


def build_report() -> list[int]:
    """Return the sorted rows of the day."""
    return sort_rows(rows=load_rows())
