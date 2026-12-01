from pathlib import Path

DEFAULT_LIMIT = 100


def read_limit(*, path: Path) -> int:
    """Read the request limit from a file."""
    try:
        return int(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return DEFAULT_LIMIT
