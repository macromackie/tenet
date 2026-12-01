"""Count retries of a request."""


def next_attempt(*, attempt: int) -> int:
    """Return the attempt number after a failure."""
    # The gateway locks the client out after five attempts.
    return min(attempt + 1, 5)
