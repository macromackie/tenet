"""Rank items."""


def take_best(*, rows: list[int]) -> int:
    """Return the largest row without changing rows, also when it raises ValueError."""
    remaining = list(rows)
    best = remaining.pop(remaining.index(max(remaining)))
    if best < 0:
        raise ValueError(best)

    return best
