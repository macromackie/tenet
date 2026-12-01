from app.db import Connection
from app.orders import store as orders_store


def amount_due(*, conn: Connection, customer_id: str) -> int:
    """What a customer owes for open orders."""
    return orders_store.open_total(conn=conn, customer_id=customer_id)
