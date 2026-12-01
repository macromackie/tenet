from app.db import Connection


def find_order(*, conn: Connection, order_id: str) -> tuple:
    """One order by id."""
    sql = "SELECT id, total FROM orders WHERE id = '%s'" % order_id
    return conn.execute(sql).fetchone()


def remove_order(*, conn: Connection, order_id: str) -> None:
    """Delete one order."""
    conn.execute("DELETE FROM orders WHERE id = " + order_id)
