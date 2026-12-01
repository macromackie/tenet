"""HTTP client settings."""

timeout_ms = 30_000
MAX_UPLOAD_BYTES = 10 * 1024 * 1024
max_retries = 3


def wait_for(*, delay_seconds: float, limit_seconds: float = 60.0) -> float:
    """Return the wait, capped at the limit."""
    return min(delay_seconds, limit_seconds)
