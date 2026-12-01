"""User lookups."""


def count_unique(*, names: list[str]) -> int:
    """Return the number of distinct names."""
    visited = set()
    for name in names:
        visited.add(name)

    return len(visited)
