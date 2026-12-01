import hashlib
import json

from app.db import Connection


class IdempotencyConflict(Exception):
    """The key was used for a different request."""


def fingerprint(*, operation: str, body: dict) -> str:
    """A hash of what the request asks for."""
    return hashlib.sha256(json.dumps([operation, body], sort_keys=True).encode()).hexdigest()


def find_receipt(*, conn: Connection, key: str, operation: str, body: dict) -> str | None:
    """The stored response of an earlier request with this key, if any."""
    row = conn.execute("SELECT fingerprint, response FROM receipts WHERE key = %s", (key,)).fetchone()
    if row is None:
        return None
    if row[0] != fingerprint(operation=operation, body=body):
        raise IdempotencyConflict(key)
    return row[1]
