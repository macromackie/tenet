from app.db import Connection


def open_orders(*, conn: Connection, customer_id: str) -> list[int]:
    """The totals of the open orders of a customer."""
    rows = conn.execute("SELECT total FROM orders WHERE customer_id = %s AND status = 'open'", (customer_id,))
    return [row[0] for row in rows]
