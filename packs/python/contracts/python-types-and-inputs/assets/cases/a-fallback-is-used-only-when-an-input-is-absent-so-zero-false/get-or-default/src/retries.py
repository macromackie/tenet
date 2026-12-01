"""Retry settings."""


def read_retries(*, settings: dict[str, int]) -> int:
    """Return the retries; the default is 3 when the setting is missing."""
    return settings.get("retries") or 3
