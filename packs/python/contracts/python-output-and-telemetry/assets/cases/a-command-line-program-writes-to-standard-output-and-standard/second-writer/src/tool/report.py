"""The summary of a run."""

import sys


def summarize(*, counts: dict[str, int]) -> None:
    """Write one line per count."""
    for name, count in sorted(counts.items()):
        sys.stdout.write(f"{name}: {count}\n")
