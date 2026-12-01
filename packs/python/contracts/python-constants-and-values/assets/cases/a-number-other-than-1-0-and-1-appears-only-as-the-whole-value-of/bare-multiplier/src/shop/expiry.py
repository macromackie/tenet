"""Expiry of orders."""


def expires_at(*, now: int, days: int) -> int:
    """Return when an order that starts at `now` expires."""
    return now + days * 86400
