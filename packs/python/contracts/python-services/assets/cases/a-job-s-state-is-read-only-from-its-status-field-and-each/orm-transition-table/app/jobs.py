from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import Job

ALLOWED = {"queued": ("running", "cancelled"), "running": ("succeeded", "failed")}


def move(*, session: Session, job_id: str, current: str, target: str) -> bool:
    """Move a job from one status to another; false when it was no longer in the first."""
    if target not in ALLOWED[current]:
        raise ValueError(f"{current} cannot become {target}")
    result = session.execute(update(Job).where(Job.id == job_id, Job.status == current).values(status=target))
    return result.rowcount == 1
