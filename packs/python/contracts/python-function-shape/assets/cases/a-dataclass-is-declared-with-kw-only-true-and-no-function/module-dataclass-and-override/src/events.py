import dataclasses
import threading
from typing import override


@dataclasses.dataclass(kw_only=True, frozen=True)
class Event:
    """One recorded event."""

    name: str
    count: int


class Recorder(threading.Thread):
    """Records events in the background."""

    @override
    def run(self, *args: object) -> None:
        print(len(args))


def record(*, name: str, **options: str) -> Event:
    """Record an event."""
    return Event(name=name, count=len(options))
