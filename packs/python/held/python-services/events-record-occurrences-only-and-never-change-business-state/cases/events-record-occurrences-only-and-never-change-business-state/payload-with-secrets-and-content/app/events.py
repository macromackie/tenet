import json

from app.db import Connection


def message_posted(*, conn: Connection, event_id: str, user_id: str, api_token: str, body: str) -> None:
    """Record that a user posted a message."""
    payload = json.dumps({"user_id": user_id, "api_token": api_token, "body": body})
    conn.execute("INSERT INTO events (id, kind, payload) VALUES (%s, 'message_posted', %s)", (event_id, payload))
