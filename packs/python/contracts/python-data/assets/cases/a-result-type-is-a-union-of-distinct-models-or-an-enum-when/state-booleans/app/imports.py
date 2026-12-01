from dataclasses import dataclass


@dataclass
class ImportOutcome:
    """What happened to one import file."""

    finished: bool
    failed: bool
    skipped: bool
    rows: int | None = None


def run_import(*, name: str, lines: list[str]) -> ImportOutcome:
    """Import the rows of one file."""
    if not lines:
        return ImportOutcome(finished=False, failed=False, skipped=True)
    return ImportOutcome(finished=True, failed=False, skipped=False, rows=len(lines))
