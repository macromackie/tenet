"""Token rules."""


def is_expired(*, age_seconds: int) -> bool:
    """Return True when the token is older than an hour."""
    return age_seconds > 3600


def has_scope(*, scopes: list[str], scope: str) -> bool:
    """Return True when the scope is granted."""
    return scope in scopes


async def can_refresh(*, age_seconds: int) -> bool:
    """Return True when the token may be refreshed."""
    return not is_expired(age_seconds=age_seconds)
