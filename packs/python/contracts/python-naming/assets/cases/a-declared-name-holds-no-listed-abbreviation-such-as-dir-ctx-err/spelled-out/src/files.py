"""Read files."""

from pathlib import Path


def read_config(*, directory: Path, request_id: str) -> str:
    """Return the config text for a request."""
    try:
        return (directory / "config.txt").read_text()
    except OSError as error:
        message = f"{request_id}: {error}"
        raise RuntimeError(message) from error
