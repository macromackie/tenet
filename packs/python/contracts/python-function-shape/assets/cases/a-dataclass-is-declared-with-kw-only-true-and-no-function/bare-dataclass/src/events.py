from dataclasses import dataclass


@dataclass(frozen=True)
class Event:
    """One recorded event."""

    name: str
    count: int
