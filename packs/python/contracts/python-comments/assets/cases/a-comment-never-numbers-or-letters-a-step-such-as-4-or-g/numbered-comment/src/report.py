"""Build the daily report."""


def build_report() -> list[int]:
    """Return the sorted rows of the day."""
    # 1. Load the rows.
    rows = [3, 1, 2]
    # 2. Sort them.
    return sorted(rows)
