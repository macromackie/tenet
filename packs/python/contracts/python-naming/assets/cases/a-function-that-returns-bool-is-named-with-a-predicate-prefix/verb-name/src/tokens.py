"""Token rules."""


async def check_ready(*, scopes: list[str]) -> bool:
    """Return True when any scope is granted."""
    return len(scopes) > 0
