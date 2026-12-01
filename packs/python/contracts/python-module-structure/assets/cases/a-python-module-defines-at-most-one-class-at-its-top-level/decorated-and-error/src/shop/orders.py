"""Orders."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Order:
    """One order."""

    sku: str


class OrderNotFoundError(Exception):
    """Raised when an order does not exist."""
