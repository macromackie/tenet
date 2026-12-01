"""Orders and their totals."""

__all__ = ["total"]


def total(*, lines: list[int]) -> int:
    return sum(lines)


def helper(*, lines: list[int]) -> int:
    return len(lines)
