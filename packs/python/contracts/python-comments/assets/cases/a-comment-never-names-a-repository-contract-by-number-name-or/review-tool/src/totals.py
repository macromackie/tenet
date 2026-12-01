"""Sum order lines."""


def sum_lines(*, lines: list[int]) -> int:
    """Return the sum of the lines."""
    # Tenet flagged the old loop, so this uses sum().
    return sum(lines)
