from enum import Enum


class Carrier(Enum):
    """The carriers we ship with."""

    POST = "post"
    COURIER = "courier"
    LOCKER = "locker"


def read_days(*, carrier: Carrier) -> int:
    """The delivery days of a carrier."""
    match carrier:
        case Carrier.POST:
            return 3
        case Carrier.COURIER:
            return 1
        case Carrier.LOCKER:
            return 3
