from app.db import Connection


def amount_due(*, conn: Connection, customer_id: str) -> int:
    """What a customer owes for open orders."""
    return conn.execute("SELECT sum(total) FROM orders WHERE customer_id = %s AND status = 'open'", (customer_id,)).fetchone()[0]
