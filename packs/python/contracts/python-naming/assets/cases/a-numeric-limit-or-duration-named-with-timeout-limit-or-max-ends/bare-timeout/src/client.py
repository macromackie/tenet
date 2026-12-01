"""HTTP client settings."""

timeout = 30


def wait_for(*, delay_seconds: float) -> float:
    """Return the wait, capped at the timeout."""
    return min(delay_seconds, timeout)
