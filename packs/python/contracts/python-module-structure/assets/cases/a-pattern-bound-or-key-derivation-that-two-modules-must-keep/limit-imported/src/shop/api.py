"""The API."""

from shop.limits import MAX_TITLE_LENGTH


def check_title(*, title: str) -> bool:
    """Tell whether the title fits."""
    return len(title) <= MAX_TITLE_LENGTH
