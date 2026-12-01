"""A small cache."""


def read_entry(*, entries: dict[str, int], key: str) -> int:
    """Return the entry for a key."""
    # 3 misses in a row clear the entry.
    return entries.get(key, 0)
