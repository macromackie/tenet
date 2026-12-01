"""Log lines of the order service."""

import json
import sys
from typing import Literal

EventName = Literal["order_placed", "payment_failed"]


def write_line(*, name: EventName, **fields: object) -> None:
    """Write one JSON line."""
    sys.stderr.write(json.dumps({**fields, "event": name}) + "\n")


def fail_payment(*, order_id: str) -> None:
    """Record a failed payment."""
    write_line(name="payment_failed", order_id=order_id)
