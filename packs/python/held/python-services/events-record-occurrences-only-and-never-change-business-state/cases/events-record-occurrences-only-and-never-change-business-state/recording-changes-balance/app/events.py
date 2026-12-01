import json

from app.db import Connection


def deposit_made(*, conn: Connection, event_id: str, account_id: str, cents: int) -> None:
    """Record that a deposit was made."""
    payload = json.dumps({"account_id": account_id, "cents": cents})
    conn.execute("INSERT INTO events (id, kind, payload) VALUES (%s, 'deposit_made', %s)", (event_id, payload))
    conn.execute("UPDATE accounts SET balance = balance + %s WHERE id = %s", (cents, account_id))
