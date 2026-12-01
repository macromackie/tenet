from dataclasses import dataclass
from datetime import datetime


@dataclass
class Job:
    """A stored job."""

    id: str
    status: str
    started_at: datetime | None
    finished_at: datetime | None


def describe(*, job: Job) -> str:
    """The state of the job."""
    if job.finished_at is not None:
        return "done"
    if job.started_at is not None:
        return "running"
    return "queued"
