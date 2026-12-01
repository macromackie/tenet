"""Pricing of one item: not a common or misc module."""

DATA_URL = "https://example.com/data"


class OrderManagerConfig:
    """Settings of the order manager."""

    def __init__(self, *, retries: int) -> None:
        self.retries = retries


def price_of_item(*, cents: int) -> int:
    """Return the price of one item."""
    return cents
