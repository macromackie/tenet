"""Run the tool with python -m tool."""

from enum import IntEnum
from pathlib import Path

from tool.config import ConfigError, load


class Status(IntEnum):
    """The closed set of exit statuses."""

    DONE = 0
    CONFIG_ERROR = 2


try:
    load(path=Path("tool.json"))
except ConfigError:
    raise SystemExit(Status.CONFIG_ERROR) from None
raise SystemExit(Status.DONE)
