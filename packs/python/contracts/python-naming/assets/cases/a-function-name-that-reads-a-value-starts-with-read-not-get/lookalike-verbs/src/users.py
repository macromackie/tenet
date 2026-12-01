"""User reads."""


def _read_user(*, users: dict[int, str], user_id: int) -> str:
    """Return the name of a user, or an empty name."""
    return users.get(user_id, "")


def forget_user(*, users: dict[int, str], user_id: int) -> None:
    """Remove a user."""
    users.pop(user_id, None)


def prefetch_names(*, users: dict[int, str]) -> list[str]:
    """Return every name."""
    getter = users.values
    loader_count = len(users)
    return list(getter()) if loader_count else []
