from app.db import Connection


def create_payment(*, conn: Connection, idempotency_key: str, account_id: str, cents: int) -> str:
    """Charge an account once per idempotency key."""
    with conn.transaction():
        found = conn.execute("SELECT payment_id FROM receipts WHERE key = %s", (idempotency_key,)).fetchone()
        if found is not None:
            return found[0]
        payment_id = conn.execute(
            "INSERT INTO payments (account_id, cents) VALUES (%s, %s) RETURNING id",
            (account_id, cents),
        ).fetchone()[0]
        conn.execute("INSERT INTO receipts (key, payment_id) VALUES (%s, %s)", (idempotency_key, payment_id))
    return payment_id
