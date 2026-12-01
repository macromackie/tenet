"""Job statuses."""


def next_status(*, status: str) -> str:
    """Return the status after the current one.

    FIXME: this ignores failed jobs.
    """
    return status
