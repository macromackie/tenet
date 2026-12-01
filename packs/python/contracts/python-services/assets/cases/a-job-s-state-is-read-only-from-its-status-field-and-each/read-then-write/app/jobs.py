from app.db import Connection


def claim(*, conn: Connection, job_id: str) -> bool:
    """Move a queued job to running."""
    status = conn.execute("SELECT status FROM jobs WHERE id = %s", (job_id,)).fetchone()[0]
    if status != "queued":
        return False
    conn.execute("UPDATE jobs SET status = 'running' WHERE id = %s", (job_id,))
    return True
