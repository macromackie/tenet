"""Write a report."""

from pathlib import Path


def write_report(*, target: Path) -> None:
    """Write an empty report to the target."""
    target.write_text("", encoding="utf-8")
