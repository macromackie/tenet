from app.db import Connection


class StaleRevision(Exception):
    """The order changed since the caller read it."""


def save_order(*, conn: Connection, order_id: str, note: str, lines: list[tuple[str, int]], revision: int) -> None:
    """Save an order and its lines at the revision the caller read."""
    with conn.transaction():
        result = conn.execute(
            "UPDATE orders SET note = %s, revision = revision + 1 WHERE id = %s AND revision = %s",
            (note, order_id, revision),
        )
        if result.rowcount == 0:
            raise StaleRevision(order_id)
        conn.execute("DELETE FROM order_lines WHERE order_id = %s", (order_id,))
        for sku, quantity in lines:
            conn.execute("INSERT INTO order_lines (order_id, sku, quantity) VALUES (%s, %s, %s)", (order_id, sku, quantity))
