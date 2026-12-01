"""User reads."""


def read_user(*, users: dict[int, str], user_id: int) -> str:
    """Return the name of a user, or an empty name."""
    return users.get(user_id, "")


def read_names(*, users: dict[int, str]) -> list[str]:
    """Return every name."""
    return list(users.values())
