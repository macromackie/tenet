"""Orders and their totals."""

from typing import overload

__all__ = ["Order", "total"]


def helper(*, lines: list[int]) -> int:
    return len(lines)


@overload
def total(*, lines: list[int]) -> int: ...
@overload
def total(*, lines: tuple[int, ...]) -> int: ...
def total(*, lines):
    """Return the sum of the lines."""

    def add(left: int, right: int) -> int:
        return left + right

    result = 0
    for line in lines:
        result = add(result, line)

    return result


class _Cursor:
    def advance(self) -> None:
        self.position = 1


class Order:
    """An order of priced lines."""

    def __init__(self, *, lines: list[int]) -> None:
        """Store the price of each line."""
        self._lines = lines

    @property
    def lines(self) -> list[int]:
        """Return the lines."""
        return self._lines

    @lines.setter
    def lines(self, value: list[int]) -> None:
        self._lines = value

    def __repr__(self) -> str:
        return f"Order({self._lines})"
