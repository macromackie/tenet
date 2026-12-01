"""Exports of the user table."""

import sys


def export_csv(rows: list[dict]) -> str:
    """Write the rows as CSV."""
    return "\n".join(",".join(str(value) for value in row.values()) for row in rows)


def export_user(*, fmt: str, rows: list[dict]) -> str:
    """Export rows in the format named by the request."""
    exporter = getattr(sys.modules[__name__], fmt)
    return exporter(rows)
