from app.db import Connection


def consume(*, conn: Connection, event_id: str, kind: str) -> None:
    """Handle one delivered event."""
    conn.execute("UPDATE counters SET value = value + 1 WHERE name = %s", (kind,))
