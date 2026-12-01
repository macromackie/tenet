"""Paging."""


def read_page(*, rows: list[int], limit: int | None = None) -> list[int]:
    """Return the first rows; the limit defaults to 100."""
    limit = limit or 100
    return rows[:limit]
