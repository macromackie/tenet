"""HTTP client settings."""


class RateLimiter:
    """A limiter."""


rate_limiter = RateLimiter()
timeout_error = TimeoutError


def wait_for(*, delay_seconds: float, timeout_seconds: float = 60.0) -> float:
    """Return the wait, capped at the timeout."""
    largest = max(delay_seconds, 1.0)
    return min(largest, timeout_seconds)
