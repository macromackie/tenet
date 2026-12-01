"""Build a report."""


def build_report(*, rows: list[int]) -> list[int]:
    """Return the rows in order."""
    return sort_rows(rows=rows)


def sort_rows(*, rows: list[int]) -> list[int]:
    """Return the rows sorted."""
    return sorted(rows)


def is_empty(*, rows: list[int]) -> bool:
    """Return True when there are no rows."""
    return not rows


def main() -> None:
    """Print a report."""
    print(build_report(rows=[3, 1, 2]))
