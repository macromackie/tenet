"""User lookups."""


def index_users(*, names: list[str]) -> dict[int, str]:
    """Return the names by position."""
    mapping = {}
    for index, name in enumerate(names):
        mapping[index] = name

    return mapping
