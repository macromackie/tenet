"""Token rules."""

Seconds = int


def _is_expired(*, age_seconds: Seconds) -> bool:
    """Return True when the token is older than an hour."""
    return age_seconds > 3600


def has_scope(*, scopes: list[str], scope: str) -> "bool":
    """Return True when the scope is granted."""
    return scope in scopes


def expired_ages(*, ages: list[Seconds]) -> list[Seconds]:
    """Return the ages that are older than an hour."""
    return [age for age in ages if _is_expired(age_seconds=age)]
