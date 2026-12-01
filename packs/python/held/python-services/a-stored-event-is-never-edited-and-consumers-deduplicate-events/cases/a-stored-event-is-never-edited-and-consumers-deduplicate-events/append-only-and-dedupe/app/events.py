from app.db import Connection


def append(*, conn: Connection, event_id: str, kind: str, payload: str) -> None:
    """Store an event; it is never changed afterwards."""
    conn.execute("INSERT INTO events (id, kind, payload) VALUES (%s, %s, %s)", (event_id, kind, payload))


def consume(*, conn: Connection, event_id: str, kind: str) -> bool:
    """Handle an event once; false when it was delivered before."""
    with conn.transaction():
        seen = conn.execute("INSERT INTO processed_events (event_id) VALUES (%s) ON CONFLICT DO NOTHING", (event_id,))
        if seen.rowcount == 0:
            return False
        conn.execute("UPDATE counters SET value = value + 1 WHERE name = %s", (kind,))
    return True
