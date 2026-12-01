"""The entry point of the tool."""

import sys
from pathlib import Path


def check(*, path: Path) -> bool:
    """Tell whether the file is non-empty."""
    return path.stat().st_size > 0


def main() -> None:
    """Check every file and exit with the number of empty ones."""
    failures = [path for path in Path("data").glob("*.json") if not check(path=path)]
    sys.exit(len(failures))


if __name__ == "__main__":
    main()
