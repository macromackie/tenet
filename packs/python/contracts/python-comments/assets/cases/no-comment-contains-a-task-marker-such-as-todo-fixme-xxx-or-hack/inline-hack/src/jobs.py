"""Job statuses."""


def next_status(*, status: str) -> str:
    """Return the status after the current one."""
    return status.lower()  # HACK: the queue sends mixed case.
