"""Count retries of a request."""

MAX_ATTEMPTS = 5


def next_attempt(*, attempt: int) -> int:
    """Return the attempt number after a failure, capped because the gateway locks the client out after five attempts."""
    following = attempt + 1
    if following > MAX_ATTEMPTS:
        return MAX_ATTEMPTS

    return following
