import logging

from app.db import Connection

LOG = logging.getLogger(__name__)

FIND_BY_PREFIX = (
    "SELECT id, total "
    "FROM orders "
    "WHERE customer_id = %(customer)s AND label LIKE %(pattern)s"
)


def find_by_prefix(*, conn: Connection, customer_id: str, prefix: str) -> list[tuple]:
    """The orders of a customer whose label starts with a prefix."""
    rows = conn.execute(FIND_BY_PREFIX, {"customer": customer_id, "pattern": f"{prefix}%"}).fetchall()
    LOG.info(f"found {len(rows)} orders")
    return rows
