import httpx

from app.db import Connection


def dispatch_batch(*, conn: Connection) -> int:
    """Send the undelivered outbox rows; a failed send is retried on the next run."""
    rows = conn.execute("SELECT id, topic, payload FROM outbox WHERE delivered_at IS NULL ORDER BY id LIMIT 50").fetchall()
    for row_id, topic, payload in rows:
        httpx.post(f"https://warehouse.example.com/{topic}", content=payload).raise_for_status()
        conn.execute("UPDATE outbox SET delivered_at = now() WHERE id = %s", (row_id,))
    return len(rows)
