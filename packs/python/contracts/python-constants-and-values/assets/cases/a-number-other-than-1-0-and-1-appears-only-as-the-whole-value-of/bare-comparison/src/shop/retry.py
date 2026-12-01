"""Retries."""


def should_retry(*, attempts: int) -> bool:
    """Tell whether another attempt is allowed."""
    return attempts < 5
