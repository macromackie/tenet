"""The API."""

from shop.limits import MAX_TITLE_LENGTH as TITLE_LIMIT
from shop.limits import profile_key


def check_title(*, title: str) -> bool:
    """Tell whether the title fits."""
    return len(title) <= TITLE_LIMIT


def store_profile(*, cache: dict[str, str], user_id: int, text: str) -> None:
    """Store the profile text of a user."""
    cache[profile_key(user_id=user_id)] = text
