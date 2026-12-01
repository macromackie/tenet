"""HTTP client settings."""


def read_page(*, rows: list[int], limit: int = 100) -> list[int]:
    """Return the first rows."""
    return rows[:limit]
