"""The entry point of the tool."""

import sys
from pathlib import Path

from tool.config import load


def main() -> int:
    """Run the tool."""
    load(path=Path("tool.json"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
