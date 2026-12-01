"""A small cache."""


def read_entry(*, entries: dict[str, int], key: str) -> int:
    """Return the entry for a key."""
    # Missing keys count as zero because callers add to the result, and
    # a miss that raised would make every caller write a guard for it,
    # which is why the default lives here.
    value = entries.get(key, 0)  # pyright: ignore[reportArgumentType]

    return value
