"""Log lines of the order service."""

import json
import logging

log = logging.getLogger("orders")


def emit(*, event: str, **fields: object) -> None:
    """Write one log line."""
    log.info(json.dumps({"event": event, **fields}))


def place_order(*, order_id: str) -> None:
    """Place an order."""
    emit(event="order_placed", order_id=order_id)


def replay_order(*, order_id: str) -> None:
    """Place an order again."""
    emit(event="OrderPlaced", order_id=order_id)


def import_order(*, order_id: str) -> None:
    """Place an imported order."""
    emit(event="order placed (import)", order_id=order_id)
