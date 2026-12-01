"""Expiry of orders."""

SECONDS_PER_DAY = 86400
DEFAULT_DAYS = 2


def expires_at(*, now: int, days: int = DEFAULT_DAYS, grace: int = 3) -> int:
    """Return when an order that starts at `now` expires."""
    return now + days * SECONDS_PER_DAY + grace


def zip_code(*, address: list[str]) -> str:
    """Return the third line of the address."""
    return address[2]
