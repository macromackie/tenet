import json
from datetime import datetime

from app.db import Connection


def order_shipped(*, conn: Connection, event_id: str, order_id: str, carrier: str, at: datetime) -> None:
    """Record that an order shipped."""
    payload = json.dumps({"order_id": order_id, "carrier": carrier, "shipped_at": at.isoformat()})
    conn.execute("INSERT INTO events (id, kind, payload) VALUES (%s, 'order_shipped', %s)", (event_id, payload))
