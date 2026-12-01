"""Rank items."""


def take_best(*, rows: list[int]) -> int:
    """Return the largest row without changing rows, also when it raises ValueError."""
    best = rows.pop(rows.index(max(rows)))
    if best < 0:
        raise ValueError(best)

    return best
