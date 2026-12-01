import hashlib
import json

from fastapi import HTTPException

from app.db import Connection


def replay(*, conn: Connection, key: str, operation: str, body: dict) -> str | None:
    """The original response of an exact retry; a conflict for the same key with other content."""
    row = conn.execute("SELECT fingerprint, response FROM receipts WHERE key = %s", (key,)).fetchone()
    if row is None:
        return None
    wanted = hashlib.sha256(json.dumps({"op": operation, "body": body}, sort_keys=True).encode()).hexdigest()
    if row[0] == wanted:
        return row[1]
    raise HTTPException(status_code=409, detail="idempotency key already used for another request")
