"""Job statuses."""

from enum import Enum


class Status(Enum):
    """The statuses of a job."""

    TODO = "todo"
    DONE = "done"


SIZES = ["XXL", "XXXL"]


def next_status(*, status: str) -> str:
    """Return the status after the current one."""
    # A finished job never reopens.
    if status == Status.DONE.value:
        return "done"

    return "running"
