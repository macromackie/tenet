from app.db import Connection


def find_order(*, conn: Connection, order_id: str) -> tuple:
    """One order by id."""
    return conn.execute(f"SELECT id, total FROM orders WHERE id = '{order_id}'").fetchone()
