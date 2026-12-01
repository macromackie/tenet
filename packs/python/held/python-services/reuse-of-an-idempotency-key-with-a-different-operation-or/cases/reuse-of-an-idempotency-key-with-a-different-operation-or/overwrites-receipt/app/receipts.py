from app.db import Connection


def store_receipt(*, conn: Connection, key: str, fingerprint: str, response: str) -> None:
    """Remember the response of a request under its key."""
    conn.execute(
        "INSERT INTO receipts (key, fingerprint, response) VALUES (%s, %s, %s) "
        "ON CONFLICT (key) DO UPDATE SET fingerprint = EXCLUDED.fingerprint, response = EXCLUDED.response",
        (key, fingerprint, response),
    )
