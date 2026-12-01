"""Log lines of the order service."""

import logging

log = logging.getLogger("orders")


def place_order(*, order_id: str) -> None:
    """Place an order."""
    log.info("placed order %s for the customer", order_id)
