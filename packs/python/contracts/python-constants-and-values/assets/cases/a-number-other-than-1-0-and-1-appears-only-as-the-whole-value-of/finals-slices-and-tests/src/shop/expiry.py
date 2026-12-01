"""Expiry of orders."""

from typing import Final

_SECONDS_PER_DAY: Final = 86_400
HALF: Final = -0.5


def expires_at(*, now: int, days: int, offset: int = -5) -> float:
    """Return when an order that starts at `now` expires."""
    return now + days * _SECONDS_PER_DAY + offset + 0.0 + 1.0


def prefix(*, text: str) -> str:
    """Return the characters from the third to the fifth."""
    return text[2:5]
