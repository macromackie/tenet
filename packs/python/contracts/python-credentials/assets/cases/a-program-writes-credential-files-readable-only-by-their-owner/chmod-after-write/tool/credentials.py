import os
from pathlib import Path


def save_token(*, path: Path, token: str) -> None:
    """Write the token file."""
    with path.open("w") as handle:
        handle.write(token)
    os.chmod(path, 0o600)
