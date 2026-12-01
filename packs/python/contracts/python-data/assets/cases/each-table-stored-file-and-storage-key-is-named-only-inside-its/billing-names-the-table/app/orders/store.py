from app.db import Connection


def open_total(*, conn: Connection, customer_id: str) -> int:
    """The sum of the open orders of a customer."""
    return conn.execute("SELECT sum(total) FROM orders WHERE customer_id = %s AND status = 'open'", (customer_id,)).fetchone()[0]
