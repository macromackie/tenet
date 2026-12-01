from enum import StrEnum


class Status(StrEnum):
    """The status of an order."""

    OPEN = "open"
    PAID = "paid"


def describe(*, status: Status) -> str | None:
    """A label for a status."""
    if status == Status.OPEN:
        return "waiting for payment"
    elif status == Status.PAID:
        return "paid"
    return None
