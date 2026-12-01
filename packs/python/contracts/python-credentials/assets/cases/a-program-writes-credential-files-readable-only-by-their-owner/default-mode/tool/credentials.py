from pathlib import Path


def save_token(*, path: Path, token: str) -> None:
    """Write the token file."""
    path.write_text(token)
