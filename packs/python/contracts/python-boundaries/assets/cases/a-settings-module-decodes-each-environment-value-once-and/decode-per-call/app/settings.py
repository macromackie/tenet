import os


def read_timeout() -> float:
    """Decode the timeout from the environment."""
    return float(os.environ["TIMEOUT_SECONDS"])


def read_workers() -> int:
    """Decode the worker count from the environment."""
    return int(os.environ["WORKERS"])
