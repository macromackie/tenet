"""Job statuses."""


def next_status(*, status: str) -> str:
    """Return the status after the current one."""
    # TODO: handle timeouts.
    return status
