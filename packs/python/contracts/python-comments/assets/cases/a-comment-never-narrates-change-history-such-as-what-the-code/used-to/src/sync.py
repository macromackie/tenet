"""Push local changes."""


def push_changes(*, changes: list[str]) -> list[str]:
    """Return the changes in the order the server applies them."""
    # Used to retry here before the 2023 rewrite.
    return sorted(changes)
