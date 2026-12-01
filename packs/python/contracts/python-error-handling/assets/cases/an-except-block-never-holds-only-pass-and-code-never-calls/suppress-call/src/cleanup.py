from contextlib import suppress as ignoring
from pathlib import Path


def remove_lock(*, path: Path) -> None:
    """Remove the lock file."""
    with ignoring(FileNotFoundError):
        path.unlink()
