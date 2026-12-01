"""Push local changes."""


def push_changes(*, changes: list[str]) -> list[str]:
    """Return the changes in the order the server applies them."""
    # The server applies changes oldest first.
    return sorted(changes)
