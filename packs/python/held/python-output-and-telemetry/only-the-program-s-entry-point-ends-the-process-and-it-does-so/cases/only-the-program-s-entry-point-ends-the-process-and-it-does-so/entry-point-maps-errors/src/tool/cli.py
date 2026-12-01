"""The entry point of the tool."""

import enum
import sys
from pathlib import Path

from tool.config import ConfigError, load


class ExitCode(enum.IntEnum):
    """Every status the program can end with."""

    OK = 0
    FAILED = 1
    BAD_CONFIG = 2


def main() -> ExitCode:
    """Run the tool."""
    try:
        load(path=Path("tool.json"))
    except ConfigError as error:
        sys.stderr.write(f"{error}\n")
        return ExitCode.BAD_CONFIG
    return ExitCode.OK


if __name__ == "__main__":
    sys.exit(main())
