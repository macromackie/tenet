"""Select jobs to run."""

from dataclasses import dataclass


@dataclass
class Job:
    """A job with its flags."""

    name: str
    is_urgent: bool
    has_owner: bool = False


def select_jobs(*, jobs: list[Job], include_done: bool = False) -> list[str]:
    """Return the names of the jobs worth running."""
    can_skip = True
    return [job.name for job in jobs if job.is_urgent or (include_done and can_skip)]
