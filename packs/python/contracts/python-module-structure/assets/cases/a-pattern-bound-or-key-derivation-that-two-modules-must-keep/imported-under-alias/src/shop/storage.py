"""The storage."""

from sqlalchemy import String

from shop import limits

TITLE_COLUMN = String(limits.MAX_TITLE_LENGTH)


def load_profile(*, cache: dict[str, str], user_id: int) -> str:
    """Return the stored profile text of a user."""
    return cache[limits.profile_key(user_id=user_id)]
