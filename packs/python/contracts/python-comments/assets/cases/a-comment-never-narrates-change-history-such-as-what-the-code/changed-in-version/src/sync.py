"""Push local changes."""


def push_changes(*, changes: list[str]) -> list[str]:
    """Return the changes in apply order. Changed in v2: now returns a list instead of a generator."""
    return sorted(changes)
