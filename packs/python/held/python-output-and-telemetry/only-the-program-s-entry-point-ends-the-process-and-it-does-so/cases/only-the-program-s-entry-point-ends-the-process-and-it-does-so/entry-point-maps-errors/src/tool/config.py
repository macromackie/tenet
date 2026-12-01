"""Read the configuration file."""

import json
from pathlib import Path


class ConfigError(Exception):
    """The configuration cannot be used."""


def load(*, path: Path) -> dict[str, str]:
    """Read the file, which must hold a JSON object."""
    if not path.exists():
        raise ConfigError(f"cannot load config {str(path)!r}: file missing")
    return json.loads(path.read_text())
