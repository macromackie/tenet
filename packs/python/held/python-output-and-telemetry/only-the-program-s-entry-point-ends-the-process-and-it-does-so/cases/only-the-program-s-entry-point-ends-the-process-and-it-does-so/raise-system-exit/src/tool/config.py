"""Read the configuration file."""

import json
from pathlib import Path


class ConfigError(Exception):
    """The configuration cannot be used; the entry point decides how the run ends, not this module."""


def load(*, path: Path) -> dict[str, str]:
    """Read the file, which must hold a JSON object; never call sys.exit here."""
    if not path.exists():
        raise ConfigError(f"cannot load config {str(path)!r}: file missing")
    return json.loads(path.read_text())
