"""The API."""

MAX_TITLE_LENGTH = 120


def check_title(*, title: str) -> bool:
    """Tell whether the title fits."""
    return len(title) <= MAX_TITLE_LENGTH
