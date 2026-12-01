import sqlite3

_db = sqlite3.connect("orders.db")


def run(*, sql: str, params: tuple = ()) -> list[tuple]:
    """Run a statement against the orders database."""
    return _db.execute(sql, params).fetchall()
