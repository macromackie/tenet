"""Read files."""

from pathlib import Path


def read_text(*, path: Path) -> str:
    """Return the text, or an empty string when the file is missing."""
    try:
        return path.read_text()
    except FileNotFoundError as err:
        return str(err)[:0]
