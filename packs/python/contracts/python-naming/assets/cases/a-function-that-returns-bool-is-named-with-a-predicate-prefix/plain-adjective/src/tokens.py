"""Token rules."""


def expired(*, age_seconds: int) -> bool:
    """Return True when the token is older than an hour."""
    return age_seconds > 3600
