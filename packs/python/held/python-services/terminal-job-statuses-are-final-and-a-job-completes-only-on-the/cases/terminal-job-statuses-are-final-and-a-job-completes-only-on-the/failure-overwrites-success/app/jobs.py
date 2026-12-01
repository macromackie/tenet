from app.db import Connection


def fail(*, conn: Connection, job_id: str, attempt: int, reason: str) -> None:
    """Record that an attempt failed."""
    conn.execute(
        "UPDATE jobs SET status = 'failed', error = %s WHERE id = %s AND attempt = %s",
        (reason, job_id, attempt),
    )
