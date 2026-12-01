import sqlite3

_db = sqlite3.connect("orders.db")


def find_total(*, order_id: str) -> int:
    """The total of one order, in cents."""
    return _db.execute("SELECT total FROM orders WHERE id = ?", (order_id,)).fetchone()[0]


def cancel(*, order_id: str) -> None:
    """Mark an order cancelled."""
    _db.execute("UPDATE orders SET status = 'cancelled' WHERE id = ?", (order_id,))
    _db.commit()
