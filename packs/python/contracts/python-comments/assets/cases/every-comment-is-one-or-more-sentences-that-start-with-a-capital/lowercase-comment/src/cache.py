"""A small cache."""


def read_entry(*, entries: dict[str, int], key: str) -> int:
    """Return the entry for a key."""
    # missing keys count as zero
    return entries.get(key, 0)
