from dataclasses import dataclass


@dataclass(frozen=True)
class Fixture:
    """A scheduled match between two teams."""

    home: str
    away: str
