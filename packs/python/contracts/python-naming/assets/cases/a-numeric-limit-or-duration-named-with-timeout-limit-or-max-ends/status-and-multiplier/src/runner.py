"""Run a command under a time limit."""

TIMEOUT_EXIT_STATUS = 124
RUN_TIMEOUT_SECONDS = 60


def scale_timeout(*, timeout_multiplier: float) -> float:
    """Return the time limit in seconds, scaled by the multiplier."""
    return RUN_TIMEOUT_SECONDS * timeout_multiplier
