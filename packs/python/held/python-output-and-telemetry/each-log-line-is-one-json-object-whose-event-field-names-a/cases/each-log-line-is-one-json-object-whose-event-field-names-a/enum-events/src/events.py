"""Log lines of the order service."""

import enum
import json
import logging

log = logging.getLogger("orders")


class Event(enum.StrEnum):
    """Every event the service logs."""

    ORDER_PLACED = "order_placed"
    PAYMENT_FAILED = "payment_failed"


def emit(*, event: Event, **fields: object) -> None:
    """Write one log line."""
    log.info(json.dumps({"event": event.value, **fields}))


def place_order(*, order_id: str) -> None:
    """Place an order."""
    emit(event=Event.ORDER_PLACED, order_id=order_id)
