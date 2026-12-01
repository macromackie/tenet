"""Push local changes."""


def push_changes(*, changes: list[str]) -> list[str]:
    """Return the changes in the order the server applies them."""
    # The previous page's last change is the oldest one, and old changes go first.
    ordered = list(changes)
    ordered.sort()

    return ordered
