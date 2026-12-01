import logging

from app.orders.store import queries

LOG = logging.getLogger(__name__)


def order_total(*, conn, order_id: str) -> int:
    """Select the rows from the store and add them up."""
    LOG.info("Select the order from the list of open orders")
    return queries.find_total(conn=conn, order_id=order_id)
