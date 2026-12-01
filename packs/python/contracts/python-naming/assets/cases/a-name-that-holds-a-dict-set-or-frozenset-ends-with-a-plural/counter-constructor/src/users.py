"""User lookups."""

from collections import Counter


def count_roles(*, roles: list[str]) -> int:
    """Return the number of distinct roles."""
    tally = Counter(roles)

    return len(tally)
