"""Count retries of a request."""


def is_first_attempt(*, attempt: int) -> bool:
    """Return True when the attempt equals zero, otherwise return False."""
    return attempt == 0
