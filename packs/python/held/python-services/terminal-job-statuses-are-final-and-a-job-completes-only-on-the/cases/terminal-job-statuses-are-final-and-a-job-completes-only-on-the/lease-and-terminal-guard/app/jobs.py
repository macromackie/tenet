from app.db import Connection

FINAL = ("succeeded", "failed", "cancelled")


def complete(*, conn: Connection, job_id: str, lease_id: str, result: str) -> bool:
    """Store the verdict of the attempt that holds the lease."""
    done = conn.execute(
        "UPDATE jobs SET status = 'succeeded', result = %s "
        "WHERE id = %s AND lease_id = %s AND status NOT IN %s",
        (result, job_id, lease_id, FINAL),
    )
    return done.rowcount == 1
