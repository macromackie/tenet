"""Row helpers."""


def sum_rows(*, rows: list[int]) -> int:
    """Return the sum of the rows."""
    total = 0
    for total in rows:
        total += 1

    return total
