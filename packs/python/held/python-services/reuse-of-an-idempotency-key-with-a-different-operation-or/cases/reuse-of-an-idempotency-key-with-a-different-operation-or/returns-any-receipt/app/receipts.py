from app.db import Connection


def find_receipt(*, conn: Connection, key: str, operation: str, body: dict) -> str | None:
    """The stored response of an earlier request with this key, if any."""
    row = conn.execute("SELECT response FROM receipts WHERE key = %s", (key,)).fetchone()
    return None if row is None else row[0]
