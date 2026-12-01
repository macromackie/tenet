from app.db import Connection
from app.orders import store


def order_total(*, conn: Connection, order_id: str) -> int:
    """Select the rows of the order from the store and add them up."""
    return store.find_total(conn=conn, order_id=order_id)
