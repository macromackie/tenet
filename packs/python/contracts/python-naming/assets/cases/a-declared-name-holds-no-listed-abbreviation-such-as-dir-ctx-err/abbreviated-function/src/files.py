"""Read files."""

from pathlib import Path


def read_cfg(*, directory: Path) -> str:
    """Return the config text."""
    return (directory / "config.txt").read_text()
