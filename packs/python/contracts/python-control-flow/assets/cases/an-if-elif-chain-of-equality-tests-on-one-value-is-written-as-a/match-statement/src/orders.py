from enum import StrEnum


class Status(StrEnum):
    """The status of an order."""

    OPEN = "open"
    PAID = "paid"


def describe(*, status: Status) -> str | None:
    """A label for a status."""
    match status:
        case Status.OPEN:
            return "waiting for payment"
        case Status.PAID:
            return "paid"

    return None
