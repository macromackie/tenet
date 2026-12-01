from app.db import Connection


def append(*, conn: Connection, event_id: str, kind: str, payload: str) -> None:
    """Store an event."""
    conn.execute("INSERT INTO events (id, kind, payload) VALUES (%s, %s, %s)", (event_id, kind, payload))


def correct(*, conn: Connection, event_id: str, payload: str) -> None:
    """Fix the payload of a stored event."""
    conn.execute("UPDATE events SET payload = %s WHERE id = %s", (payload, event_id))
