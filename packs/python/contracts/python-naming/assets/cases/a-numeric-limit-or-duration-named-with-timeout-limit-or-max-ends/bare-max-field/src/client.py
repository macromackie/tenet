"""HTTP client settings."""

from dataclasses import dataclass


@dataclass
class Upload:
    """An upload with its size cap."""

    name: str
    max_size: int
