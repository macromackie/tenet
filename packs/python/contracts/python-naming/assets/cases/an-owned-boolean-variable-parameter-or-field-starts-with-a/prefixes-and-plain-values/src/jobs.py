"""Select jobs to run."""

from dataclasses import dataclass


@dataclass
class Job:
    """A job with its flags."""

    name: str
    is_urgent: bool
    has_owner: bool = False


def select_jobs(*, jobs: list[Job], with_done: bool = False) -> list[str]:
    """Return the names of the jobs worth running."""
    _should_skip = True
    enabled = "yes"
    flags = 0
    names = []
    for job in jobs:
        if job.is_urgent or (with_done and _should_skip and enabled == "yes" and flags == 0):
            names.append(job.name)

    return names
