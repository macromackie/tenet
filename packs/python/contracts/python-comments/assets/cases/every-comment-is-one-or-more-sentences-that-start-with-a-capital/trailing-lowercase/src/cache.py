"""A small cache."""


def read_entry(*, entries: dict[str, int], key: str) -> int:
    """Return the entry for a key."""
    return entries.get(key, 0)  # fast path
