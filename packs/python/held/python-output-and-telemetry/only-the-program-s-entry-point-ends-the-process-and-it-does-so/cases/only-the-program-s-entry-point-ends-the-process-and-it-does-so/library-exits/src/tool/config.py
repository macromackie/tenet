"""Read the configuration file."""

import json
import sys
from pathlib import Path


def load(*, path: Path) -> dict[str, str]:
    """Read the file, which must hold a JSON object."""
    if not path.exists():
        sys.stderr.write(f"cannot load config {str(path)!r}: file missing\n")
        sys.exit(2)
    return json.loads(path.read_text())
