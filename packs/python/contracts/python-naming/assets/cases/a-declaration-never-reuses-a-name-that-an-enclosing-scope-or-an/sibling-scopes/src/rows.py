"""Row helpers."""


def sum_rows(*, rows: list[int]) -> int:
    """Return the sum of the rows."""
    total = 0
    for row in rows:
        total += row

    return total


def count_positive(*, rows: list[int]) -> int:
    """Return how many rows are positive."""
    positives = [row for row in rows if row > 0]
    return len(positives)
