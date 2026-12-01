"""Build a report."""


def describe_report(*, rows: list[int]) -> str:
    """Return the rows in one line."""
    return answer_count(rows=rows)


def answer_count(*, rows: list[int]) -> str:
    """Return how many rows there are."""
    return str(len(rows))
