from app.db import Connection


def record_correction(*, conn: Connection, new_id: str, corrects: str, payload: str) -> None:
    """Add an event that supersedes an earlier one."""
    conn.execute(
        "INSERT INTO events (id, kind, payload, corrects) VALUES (%s, 'correction', %s, %s)",
        (new_id, payload, corrects),
    )


def handle(*, conn: Connection, event_id: str, kind: str) -> None:
    """Handle one delivered event unless its id was handled."""
    if conn.execute("SELECT 1 FROM processed_events WHERE event_id = %s", (event_id,)).fetchone() is not None:
        return
    conn.execute("UPDATE counters SET value = value + 1 WHERE name = %s", (kind,))
    conn.execute("INSERT INTO processed_events (event_id) VALUES (%s)", (event_id,))
