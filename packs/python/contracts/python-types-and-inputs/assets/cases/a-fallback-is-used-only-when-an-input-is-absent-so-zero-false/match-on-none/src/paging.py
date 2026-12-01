"""Paging."""


def read_page(*, rows: list[int], limit: int | None = None) -> list[int]:
    """Return the first rows; the limit defaults to 100."""
    match limit:
        case None:
            size = 100
        case _:
            size = limit

    return rows[:size]
