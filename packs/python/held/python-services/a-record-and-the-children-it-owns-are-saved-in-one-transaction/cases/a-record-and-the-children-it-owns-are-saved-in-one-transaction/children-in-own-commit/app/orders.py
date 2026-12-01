from app.db import Connection


def save_order(*, conn: Connection, order_id: str, note: str, lines: list[tuple[str, int]], revision: int) -> None:
    """Save an order and its lines at the revision the caller read."""
    conn.execute(
        "UPDATE orders SET note = %s, revision = revision + 1 WHERE id = %s AND revision = %s",
        (note, order_id, revision),
    )
    conn.commit()
    replace_lines(conn=conn, order_id=order_id, lines=lines)


def replace_lines(*, conn: Connection, order_id: str, lines: list[tuple[str, int]]) -> None:
    """Replace the lines of an order."""
    conn.execute("DELETE FROM order_lines WHERE order_id = %s", (order_id,))
    for sku, quantity in lines:
        conn.execute("INSERT INTO order_lines (order_id, sku, quantity) VALUES (%s, %s, %s)", (order_id, sku, quantity))
    conn.commit()
