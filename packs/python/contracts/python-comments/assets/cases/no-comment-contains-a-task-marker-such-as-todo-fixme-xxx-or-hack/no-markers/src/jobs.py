"""Job statuses."""


def next_status(*, status: str) -> str:
    """Return the status after the current one."""
    # A finished job never reopens.
    if status == "done":
        return "done"

    return "running"
