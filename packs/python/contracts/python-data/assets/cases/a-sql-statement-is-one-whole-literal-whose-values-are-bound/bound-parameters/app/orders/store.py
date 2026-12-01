from app.db import Connection


def find_big(*, conn: Connection, customer_id: str, minimum: int) -> list[tuple]:
    """The orders of a customer above a total."""
    return conn.execute(
        "SELECT id, total FROM orders WHERE customer_id = %s AND total > %s",
        (customer_id, minimum),
    ).fetchall()
