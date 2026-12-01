"""Row helpers."""

ROWS = [3, 1, 2]


def sort_rows(*, rows: list[int]) -> list[int]:
    """Return the rows sorted."""
    ordered = sorted(rows)
    return ordered


def sum_rows(*, rows: list[int]) -> int:
    """Return the sum of the rows."""
    total = 0
    for row in rows:
        total += row

    return total
