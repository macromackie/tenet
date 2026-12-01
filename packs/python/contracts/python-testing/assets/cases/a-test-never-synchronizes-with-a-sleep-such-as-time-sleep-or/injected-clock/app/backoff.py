import time


class FakeClock:
    """A clock that records sleeps instead of waiting."""

    def __init__(self) -> None:
        self.slept: list[float] = []

    def sleep(self, seconds: float) -> None:
        """Record one sleep."""
        self.slept.append(seconds)


def wait_and_retry(*, clock: FakeClock | None = None) -> None:
    """Wait one second before a retry."""
    if clock is None:
        time.sleep(1.0)
        return

    clock.sleep(1.0)
