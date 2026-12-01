"""User lookups."""


def read_name(*, lookup: dict[int, str], user_id: int) -> str:
    """Return the name of a user."""
    return lookup[user_id]
