import os
import tempfile
from pathlib import Path


def save_token(*, path: Path, token: str) -> None:
    """Write the token file readable only by its owner."""
    descriptor, name = tempfile.mkstemp(dir=path.parent)
    os.fchmod(descriptor, 0o600)
    with os.fdopen(descriptor, "w") as handle:
        handle.write(token)
    os.replace(name, path)
