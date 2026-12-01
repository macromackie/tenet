"""Row helpers."""


def read_positive(*, text: str) -> list[int]:
    """Return the positive numbers of a comma-separated text."""
    rows = text.split(",")
    rows = [int(row) for row in rows]
    return [row for row in rows if row > 0]
