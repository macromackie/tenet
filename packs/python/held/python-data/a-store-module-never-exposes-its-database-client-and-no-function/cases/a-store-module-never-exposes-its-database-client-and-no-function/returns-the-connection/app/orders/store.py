import sqlite3

_db = sqlite3.connect("orders.db")


def connection() -> sqlite3.Connection:
    """The connection of the orders database."""
    return _db


def find_total(*, order_id: str) -> int:
    """The total of one order, in cents."""
    return _db.execute("SELECT total FROM orders WHERE id = ?", (order_id,)).fetchone()[0]
