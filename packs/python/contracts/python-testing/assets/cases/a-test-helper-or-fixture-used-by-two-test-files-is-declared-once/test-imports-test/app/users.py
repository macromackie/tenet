from dataclasses import dataclass


@dataclass(kw_only=True)
class User:
    """A user."""

    name: str
    is_active: bool
