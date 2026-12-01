"""User reads."""


def get_user(*, users: dict[int, str], user_id: int) -> str:
    """Return the name of a user."""
    return users[user_id]
