"""Shared limits and keys."""

MAX_TITLE_LENGTH = 120


def profile_key(*, user_id: int) -> str:
    """Return the cache key of a user profile."""
    return f"user:{user_id}:profile"
