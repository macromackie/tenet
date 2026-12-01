import os
from pathlib import Path


def save_token(*, path: Path, token: str) -> None:
    """Write the token file readable only by its owner."""
    temporary = path.with_suffix(".tmp")
    descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w") as handle:
        handle.write(token)
    os.replace(temporary, path)
