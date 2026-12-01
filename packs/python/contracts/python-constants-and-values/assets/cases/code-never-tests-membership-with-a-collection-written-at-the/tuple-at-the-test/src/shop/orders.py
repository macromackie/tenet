"""Orders."""


def is_final(*, state: str) -> bool:
    """Tell whether the order can no longer change."""
    return state in ("done", "failed")
