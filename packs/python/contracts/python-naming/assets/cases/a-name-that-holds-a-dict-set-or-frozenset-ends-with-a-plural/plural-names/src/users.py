"""User lookups."""


def index_users(*, names: list[str]) -> dict[int, str]:
    """Return the names by position."""
    users_by_id = {index: name for index, name in enumerate(names)}
    seen_names: set[str] = set()
    for name in names:
        seen_names.add(name)

    return users_by_id
