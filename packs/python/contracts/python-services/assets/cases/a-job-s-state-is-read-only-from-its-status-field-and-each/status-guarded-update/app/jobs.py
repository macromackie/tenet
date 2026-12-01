from app.db import Connection


def claim(*, conn: Connection, job_id: str) -> bool:
    """Move a queued job to running; false when another worker got it first."""
    result = conn.execute(
        "UPDATE jobs SET status = 'running' WHERE id = %s AND status = 'queued'",
        (job_id,),
    )
    return result.rowcount == 1


def is_running(*, row: dict) -> bool:
    """Whether the job is running."""
    return row["status"] == "running"
