from dataclasses import dataclass


@dataclass(frozen=True, kw_only=True)
class Event:
    """One recorded event."""

    name: str
    count: int


def record(*, name: str, **options: str) -> Event:
    """Record an event."""
    return Event(name=name, count=len(options))
