"""Build the daily report."""


def build_report() -> list[int]:
    """Return the sorted rows of the day."""
    # Python 3.12 and later keep sort stable, i.e. equal rows keep their order.
    rows = [3, 1, 2]
    # A.k.a. the day's rows, at most 3.5 pages long.
    return sorted(rows)
