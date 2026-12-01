"""Read files."""

from pathlib import Path


def read_config(*, directory: Path, request_id: str) -> str:
    """Return the config text for a request."""
    director = "director of " + request_id
    directive = director.upper()
    indirect_errors = []
    numeral = 3
    try:
        return (directory / "config.txt").read_text()
    except OSError as failure:
        indirect_errors.append(f"{directive}{numeral}: {failure}")
        raise
