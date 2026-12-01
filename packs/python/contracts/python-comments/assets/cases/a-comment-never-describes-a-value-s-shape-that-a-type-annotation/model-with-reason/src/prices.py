"""Price lists."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Line:
    """One priced line."""

    name: str
    price: int


def total_price(*, lines: list[Line]) -> int:
    """Return the total of a price list."""
    # Prices are cents, so integer addition stays exact.
    total = 0
    for line in lines:
        total += line.price

    return total
