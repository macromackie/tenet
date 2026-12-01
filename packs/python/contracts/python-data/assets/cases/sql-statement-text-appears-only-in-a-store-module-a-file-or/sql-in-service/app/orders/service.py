from app.db import Connection


def order_total(*, conn: Connection, order_id: str) -> int:
    """The total of one order, in cents."""
    row = conn.execute("SELECT total FROM orders WHERE id = %s", (order_id,)).fetchone()
    return row[0]
