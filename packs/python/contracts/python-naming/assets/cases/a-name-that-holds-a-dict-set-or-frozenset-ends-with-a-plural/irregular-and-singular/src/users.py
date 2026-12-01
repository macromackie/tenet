"""User lookups."""

ADMIN_ROLES = frozenset({"admin", "owner"})


def index_users(*, names: list[str]) -> dict[int, str]:
    """Return the names by position."""
    children = {}
    ids_by_name: dict[str, int] = {}
    config = len(names)
    item = names[0] if config else ""
    for index, name in enumerate(names):
        children[index] = name
        ids_by_name[name] = index

    return children if item or ADMIN_ROLES else {}
