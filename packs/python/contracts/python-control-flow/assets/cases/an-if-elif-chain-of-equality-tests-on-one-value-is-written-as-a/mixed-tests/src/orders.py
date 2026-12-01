from enum import StrEnum


class Status(StrEnum):
    """The status of an order."""

    OPEN = "open"
    PAID = "paid"


OPEN = Status.OPEN


def describe(*, status: Status) -> str | None:
    """A label for a status."""
    if status == OPEN:
        return "waiting for payment"
    elif status.value == "paid":
        return "paid"
    return None
