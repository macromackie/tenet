"""Count retries of a request."""


def next_attempt(*, attempt: int) -> int:
    """Return the attempt number after a failure."""
    # Add one to the attempt.
    attempt += 1
    return attempt
