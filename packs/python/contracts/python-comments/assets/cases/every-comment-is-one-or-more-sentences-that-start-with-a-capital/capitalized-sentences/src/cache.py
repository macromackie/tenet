"""A small cache."""

import os  # noqa: F401


def read_entry(*, entries: dict[str, int], key: str) -> int:
    """Return the entry for a key."""
    # Missing keys count as zero.
    value = entries.get(key, 0)  # type: ignore[arg-type]
    # `key` is already lowercase here.
    return value
