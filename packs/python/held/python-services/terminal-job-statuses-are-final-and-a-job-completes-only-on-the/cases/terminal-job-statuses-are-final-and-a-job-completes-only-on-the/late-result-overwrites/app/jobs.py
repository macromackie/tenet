from app.db import Connection


def complete(*, conn: Connection, job_id: str, attempt: int, result: str) -> bool:
    """Store the verdict of an attempt."""
    done = conn.execute(
        "UPDATE jobs SET status = 'succeeded', result = %s WHERE id = %s AND status = 'running'",
        (result, job_id),
    )
    return done.rowcount == 1
