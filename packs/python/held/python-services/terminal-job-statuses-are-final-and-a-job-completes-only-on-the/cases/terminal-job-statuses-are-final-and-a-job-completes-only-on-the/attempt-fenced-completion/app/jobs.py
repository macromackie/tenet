from app.db import Connection


def complete(*, conn: Connection, job_id: str, attempt: int, result: str) -> bool:
    """Store the verdict of one attempt; false when it is no longer the current attempt."""
    done = conn.execute(
        "UPDATE jobs SET status = 'succeeded', result = %s "
        "WHERE id = %s AND attempt = %s AND status = 'running'",
        (result, job_id, attempt),
    )
    return done.rowcount == 1
