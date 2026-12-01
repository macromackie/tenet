import logging

from app.db import Connection
from app.orders.store import open_orders

LOG = logging.getLogger(__name__)


def amount_due(*, conn: Connection, customer_id: str) -> int:
    """What a customer owes for open orders."""
    orders = open_orders(conn=conn, customer_id=customer_id)
    LOG.info("orders loaded: %d", len(orders))
    return sum(orders)
